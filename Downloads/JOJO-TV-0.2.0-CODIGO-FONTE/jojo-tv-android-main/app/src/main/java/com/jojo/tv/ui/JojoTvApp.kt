package com.jojo.tv.ui

import android.content.Context
import android.graphics.Bitmap
import android.os.Build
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
import androidx.compose.foundation.layout.heightIn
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
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.TimeZone
import java.util.Locale

private val Ink = Color(0xFF080812)
private val Panel = Color(0xFF151426)
private val Panel2 = Color(0xFF201A32)
private val Magenta = Color(0xFFE72ABF)
private val Cyan = Color(0xFF26D8E8)
private val Muted = Color(0xFFB8B2C8)
private val White = Color(0xFFF8F5FF)
private val Gold = Color(0xFFE9C349)

private enum class Destination { HOME, NEWS, LIBRARY, STORE, WATCH, ACCOUNT, PREFERENCES, PAIR }

@Composable
fun JojoTvApp() {
    val context = LocalContext.current
    val repository = remember { LibraryRepository() }
    val pairingRepository = remember { PairingRepository() }
    val vault = remember { TokenVault(context) }
    val updater = remember { AppUpdater(context) }
    val tvPreferences = remember(context) { context.getSharedPreferences("jojo_tv_preferences", Context.MODE_PRIVATE) }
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
    var selectedBrand by remember { mutableStateOf("TODAS") }
    var selectedCardProduct by remember { mutableStateOf<PpvProduct?>(null) }
    var accountMessage by remember { mutableStateOf("") }
    var disconnectConfirm by remember { mutableStateOf(false) }
    var favoriteCompanies by remember {
        mutableStateOf(
            tvPreferences.getString("favorite_companies", "WWE,AEW,NJPW,STARDOM")
                .orEmpty().split(',').map(String::trim).filter(String::isNotBlank).toSet()
        )
    }

    fun toggleFavoriteCompany(company: String) {
        val next = if (company in favoriteCompanies) favoriteCompanies - company else favoriteCompanies + company
        favoriteCompanies = next
        tvPreferences.edit().putString("favorite_companies", next.sorted().joinToString(",")).apply()
    }

    fun refreshMyAccess() {
        val token = deviceToken ?: return
        scope.launch {
            accountMessage = "Atualizando os acessos…"
            try {
                val mine = repository.loadMyAccess(token)
                ownedProducts.clear()
                ownedProducts.addAll(mine)
                accountMessage = "Acessos atualizados. ${mine.size} PPV(s) confirmado(s)."
            } catch (error: Exception) {
                accountMessage = error.message ?: "Não foi possível atualizar os acessos."
            }
        }
    }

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

    BackHandler(enabled = selectedEvent != null || selectedProduct != null || selectedCardProduct != null || disconnectConfirm || checkoutUrl.isNotBlank() || showStoreQr) {
        if (selectedCardProduct != null) selectedCardProduct = null
        else if (disconnectConfirm) disconnectConfirm = false
        else {
            showStoreQr = false
            selectedEvent = null
            selectedProduct = null
            checkoutUrl = ""
            playbackGrant = null
        }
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
                    if (!deviceToken.isNullOrBlank()) destination = Destination.ACCOUNT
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
                    favoriteCompanies = favoriteCompanies,
                    ownedProducts = ownedProducts,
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
                        selectedBrand = "TODAS"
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
                    selectedBrand = selectedBrand,
                    onlyPpv = onlyPpv,
                    onCompany = { selectedCompany = it; selectedYear = 0; selectedBrand = "TODAS" },
                    onYear = { selectedYear = it },
                    onBrand = { selectedBrand = it },
                    onTogglePpv = { onlyPpv = !onlyPpv },
                    onOpen = { selectedEvent = it },
                    onSurprise = { pool -> surprise(pool) },
                )
                Destination.STORE -> StoreScreen(
                    products = ppvProducts,
                    ownedProducts = ownedProducts,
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
                Destination.ACCOUNT -> AccountScreen(
                    connected = !deviceToken.isNullOrBlank(),
                    purchased = ownedProducts,
                    deviceName = Build.MODEL ?: "Android TV",
                    appVersion = com.jojo.tv.BuildConfig.VERSION_NAME,
                    message = accountMessage,
                    onPreferences = { destination = Destination.PREFERENCES },
                    onRefresh = ::refreshMyAccess,
                    onWatch = { destination = Destination.WATCH },
                    onDisconnect = { disconnectConfirm = true },
                    onPair = { destination = Destination.PAIR; if (pairing == null) startPairing() },
                    onOpenProduct = { selectedProduct = it },
                )
                Destination.PREFERENCES -> TvPreferencesScreen(
                    favoriteCompanies = favoriteCompanies,
                    onToggleFavorite = ::toggleFavoriteCompany,
                    onBack = { destination = Destination.ACCOUNT },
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
                owned = ownedProducts.any { owned ->
                    (product.eventId.isNotBlank() && owned.eventId == product.eventId) || owned.id == product.id
                },
                onViewCard = { selectedCardProduct = product },
                onRefreshAccess = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) {
                        busyMessage = "Conecte esta TV à conta usada na compra."
                    } else {
                        scope.launch {
                            busyMessage = "Consultando o pagamento confirmado…"
                            try {
                                val mine = repository.loadMyAccess(token)
                                ownedProducts.clear()
                                ownedProducts.addAll(mine)
                                val confirmed = mine.any { owned ->
                                    (product.eventId.isNotBlank() && owned.eventId == product.eventId) || owned.id == product.id
                                }
                                busyMessage = if (confirmed) {
                                    checkoutUrl = ""
                                    "✅ Compra confirmada! O acesso foi liberado nesta TV."
                                } else {
                                    "Ainda não recebemos a confirmação do pagamento. Aguarde alguns instantes e verifique novamente."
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
                    } else {
                        scope.launch {
                            busyMessage = "Validando sua compra no JOJO WATCH…"
                            try {
                                val eventId = product.eventId.ifBlank { throw IllegalStateException("Este PPV ainda não está vinculado a um evento para reprodução.") }
                                playbackGrant = repository.requestPlayback(eventId, token)
                                selectedProduct = null
                                checkoutUrl = ""
                                busyMessage = ""
                            } catch (error: Exception) {
                                busyMessage = error.message ?: "O JOJO WATCH não conseguiu liberar este conteúdo."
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
            FightCardDialog(product = product, onDismiss = { selectedCardProduct = null })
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
                        FocusAction("DESVINCULAR TV", accent = true, onClick = {
                            val token = deviceToken
                            if (token.isNullOrBlank()) {
                                disconnectConfirm = false
                            } else scope.launch {
                                accountMessage = "Revogando o acesso deste aparelho…"
                                try {
                                    repository.revokeDevice(token)
                                    vault.clear()
                                    deviceToken = null
                                    ownedProducts.clear()
                                    disconnectConfirm = false
                                    pairing = null
                                    destination = Destination.PAIR
                                    accountMessage = "Esta TV foi desvinculada."
                                    startPairing()
                                } catch (error: Exception) {
                                    accountMessage = error.message ?: "Não foi possível revogar esta TV no servidor."
                                    disconnectConfirm = false
                                }
                            }
                        })
                    }
                }
            }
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
        FocusAction(if (connected) "CONTA" else "CONECTAR TV", selected = destination in setOf(Destination.PAIR, Destination.ACCOUNT, Destination.PREFERENCES), compact = true, accent = true, onClick = onConnect)
    }
}

@Composable
private fun HomeScreen(
    events: List<LibraryEvent>,
    products: List<PpvProduct>,
    favoriteCompanies: Set<String>,
    ownedProducts: List<PpvProduct>,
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
                else PpvRail(products.take(12), ownedProducts, onOpenProduct)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("COMPANHIAS", "Escolha uma e navegue por ano", onShowLibrary)
                val allCompanies = listOf("WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")
                val orderedCompanies = allCompanies.sortedWith(compareByDescending<String> { it in favoriteCompanies }.thenBy { allCompanies.indexOf(it) })
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(orderedCompanies) { company ->
                        FocusAction((if (company in favoriteCompanies) "★ " else "") + company, compact = false) { onOpenCompany(company) }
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
        if (event != null) {
            RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.fillMaxSize(), event.company)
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
    selectedBrand: String,
    onlyPpv: Boolean,
    onCompany: (String) -> Unit,
    onYear: (Int) -> Unit,
    onBrand: (String) -> Unit,
    onTogglePpv: () -> Unit,
    onOpen: (LibraryEvent) -> Unit,
    onSurprise: (List<LibraryEvent>) -> Unit,
) {
    val companies = listOf("TODAS", "WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")
    val base = remember(selectedCompany, companyEvents, allEvents.size) {
        if (selectedCompany == "TODAS") allEvents.toList() else companyEvents
    }
    val years = remember(base) { base.map { it.year }.filter { it > 0 }.distinct().sortedDescending() }
    val brands = remember(base) { base.map { it.brand.ifBlank { it.show } }.filter(String::isNotBlank).distinct().sorted() }
    val filtered = remember(base, onlyPpv, selectedYear, selectedBrand) {
        base.filter {
            (!onlyPpv || it.isPpv) && (selectedYear == 0 || it.year == selectedYear) &&
                (selectedBrand == "TODAS" || it.brand.ifBlank { it.show } == selectedBrand)
        }
    }
    val rows = remember(filtered) { filtered.chunked(4) }
    Column(Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                androidx.tv.material3.Text("ACERVO", color = White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(
                    if (loading) "Carregando $selectedCompany…" else if (selectedCompany == "TODAS") "${filtered.size} eventos com vídeo compatível" else "${filtered.size} eventos no catálogo de $selectedCompany",
                    color = Muted, fontSize = 14.sp,
                )
            }
            FocusAction(if (onlyPpv) "SOMENTE PPVs: LIGADO" else "SOMENTE PPVs: DESLIGADO", selected = onlyPpv, compact = true, onClick = onTogglePpv)
            FocusAction("SURPREENDA-ME", primary = true, compact = true) { onSurprise(filtered) }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(companies) { company -> FocusAction(company, selected = selectedCompany == company, compact = true) { onCompany(company) } }
        }
        if (selectedCompany != "TODAS" && brands.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                androidx.tv.material3.Text("BRANDS / SHOWS", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(listOf("TODAS") + brands) { brand ->
                        FocusAction(brand, selected = selectedBrand == brand, compact = true) { onBrand(brand) }
                    }
                }
            }
        } else if (selectedCompany != "TODAS" && !loading) {
            StatusLine("O catálogo de $selectedCompany não informa a brand/show nos registros disponíveis. Os eventos continuam listados sem filtro de brand.")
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
            filtered.isEmpty() -> EmptyRail("Nenhum evento para esse filtro. Tente outra brand, outro ano ou TODAS.")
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
private fun StoreScreen(products: List<PpvProduct>, ownedProducts: List<PpvProduct>, connected: Boolean, onOpen: (PpvProduct) -> Unit, onOpenStoreQr: () -> Unit) {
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
                    row.forEach { product ->
                        val owned = ownedProducts.any { it.id == product.id || (product.eventId.isNotBlank() && it.eventId == product.eventId) }
                        ProductCard(product, Modifier.weight(1f), owned = owned, onClick = onOpen)
                    }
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
                items(products) { ProductCard(it, Modifier.width(260.dp), owned = true, onClick = onOpen) }
            }
        }
    }
}

@Composable
private fun AccountScreen(
    connected: Boolean,
    purchased: List<PpvProduct>,
    deviceName: String,
    appVersion: String,
    message: String,
    onPreferences: () -> Unit,
    onRefresh: () -> Unit,
    onWatch: () -> Unit,
    onDisconnect: () -> Unit,
    onPair: () -> Unit,
    onOpenProduct: (PpvProduct) -> Unit,
) {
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
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                FocusAction("PREFERÊNCIAS DESTA TV", accent = true, onClick = onPreferences)
                if (connected) {
                    FocusAction("ATUALIZAR COMPRAS", onClick = onRefresh)
                    FocusAction("ABRIR JOJO WATCH", primary = true, onClick = onWatch)
                } else FocusAction("CONECTAR PELO CELULAR", primary = true, onClick = onPair)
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
private fun TvPreferencesScreen(
    favoriteCompanies: Set<String>,
    onToggleFavorite: (String) -> Unit,
    onBack: () -> Unit,
) {
    val companies = listOf("WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")
    Column(
        Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 26.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text("PREFERÊNCIAS DA TV", color = White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text("Estas escolhas ficam salvas somente neste aparelho, não na sua conta JOJO.", color = Muted, fontSize = 14.sp)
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
        StatusLine("Configuração local: ${favoriteCompanies.size} companhia(s) favorita(s) nesta TV.")
    }
}

@Composable
private fun FightCardDialog(product: PpvProduct, onDismiss: () -> Unit) {
    ModalScrim(onDismiss) {
        Column(
            Modifier.fillMaxWidth(0.72f).heightIn(min = 260.dp, max = 560.dp).clip(RoundedCornerShape(22.dp)).background(Panel).padding(26.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    androidx.tv.material3.Text("CARD DE LUTAS", color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    androidx.tv.material3.Text(product.title, color = White, fontSize = 25.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                    val schedule = formatEventSchedule(product.eventDate, product.eventTime, System.currentTimeMillis())
                    androidx.tv.material3.Text("${product.company} · ${schedule.dateLabel}${schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()}", color = Muted, fontSize = 13.sp)
                }
                FocusAction("FECHAR", compact = true, onClick = onDismiss)
            }
            if (product.fightCard.isEmpty()) {
                StatusLine("O card ainda não foi enviado pela API da JOJOVendas para este PPV. Assim que o campo fight_card for publicado no catálogo, os combates aparecerão aqui.")
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 14.dp)) {
                    items(product.fightCard) { match ->
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Panel2).padding(13.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            androidx.tv.material3.Text(match.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            if (match.participants.isNotBlank() && match.participants != match.title) androidx.tv.material3.Text(match.participants, color = Muted, fontSize = 13.sp)
                            if (match.stipulation.isNotBlank()) androidx.tv.material3.Text(match.stipulation, color = Gold, fontSize = 12.sp)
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
private fun EventDetail(event: LibraryEvent, hasPublicPlayback: Boolean, hasExternalSources: Boolean, busyMessage: String, onDismiss: () -> Unit, onPlay: () -> Unit) {
    ModalScrim(onDismiss) {
        Row(Modifier.fillMaxWidth(0.82f).height(380.dp).clip(RoundedCornerShape(24.dp)).background(Panel).padding(28.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.width(220.dp).fillMaxHeight(), event.company)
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
private fun ProductDetail(
    product: PpvProduct,
    connected: Boolean,
    checkoutUrl: String,
    busyMessage: String,
    owned: Boolean,
    onViewCard: () -> Unit,
    onRefreshAccess: () -> Unit,
    onPlayOwned: () -> Unit,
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
    ModalScrim(onDismiss) {
        Row(Modifier.fillMaxWidth(0.86f).height(420.dp).clip(RoundedCornerShape(24.dp)).background(Panel).padding(28.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            RemoteCover(product.posterUrl, "Pôster de ${product.title}", Modifier.width(245.dp).fillMaxHeight(), "JOJO PPV")
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    androidx.tv.material3.Text("JOJO PPV · ${product.company}", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    if (owned) Tag("✅ COMPRADO", Color(0xFF39D98A))
                }
                androidx.tv.material3.Text(product.title, color = White, fontSize = 29.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text("Data do show: ${schedule.dateLabel}" + schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty(), color = Muted, fontSize = 16.sp)
                androidx.tv.material3.Text(schedule.countdown, color = if (owned) Color(0xFF39D98A) else Gold, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(product.description.ifBlank { "Evento especial disponível na loja JOJOVendas." }, color = Muted, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text(formatMoney(product.priceCents), color = Magenta, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                if (checkoutUrl.isNotBlank()) {
                    val qr = remember(checkoutUrl) { createQr(checkoutUrl) }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (qr != null) Image(qr.asImageBitmap(), null, Modifier.size(105.dp))
                        androidx.tv.material3.Text("Escaneie para pagar com segurança no celular. O acesso só aparece depois da confirmação do pagamento.", color = White, fontSize = 13.sp)
                    }
                }
                if (busyMessage.isNotBlank()) StatusLine(busyMessage)
                Spacer(Modifier.weight(1f))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FocusAction("VER CARD", accent = true, onClick = onViewCard)
                    if (owned) FocusAction("ASSISTIR AGORA", primary = true, onClick = onPlayOwned)
                    else FocusAction(if (connected) "COMPRAR PELO CELULAR" else "CONECTAR TV PARA COMPRAR", primary = true, onClick = onBuy)
                    FocusAction("FECHAR", onClick = onDismiss)
                }
                if (!owned && connected && checkoutUrl.isNotBlank()) {
                    FocusAction("JÁ PAGUEI · VERIFICAR COMPRA", accent = true, onClick = onRefreshAccess)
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
    Box(modifier.clip(RoundedCornerShape(12.dp)).background(Brush.linearGradient(listOf(Panel2, Color(0xFF401447)))), contentAlignment = Alignment.Center) {
        androidx.tv.material3.Text(fallback, color = White, fontSize = 22.sp, fontWeight = FontWeight.Black, maxLines = 1)
        if (url.isNotBlank()) {
            AsyncImage(
                model = url,
                contentDescription = contentDescription,
                modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Crop,
            )
        }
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
private fun ProductCard(product: PpvProduct, modifier: Modifier = Modifier, owned: Boolean = false, onClick: (PpvProduct) -> Unit) {
    Column(modifier.clip(RoundedCornerShape(13.dp)).background(Panel).clickFocus { onClick(product) }) {
        Box {
            RemoteCover(product.posterUrl, "Pôster de ${product.title}", Modifier.fillMaxWidth().aspectRatio(16f / 9f))
            if (owned) {
                Tag("✅ COMPRADO", Color(0xFF39D98A))
            }
        }
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            androidx.tv.material3.Text(product.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text("${product.company} · ${formatMoney(product.priceCents)}", color = Magenta, fontSize = 12.sp, fontWeight = FontWeight.Bold)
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
