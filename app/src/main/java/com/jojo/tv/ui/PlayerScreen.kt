package com.jojo.tv.ui

import android.app.Activity
import android.os.SystemClock
import android.view.MotionEvent
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.focusable
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.jojo.tv.data.PlaybackGrant
import kotlinx.coroutines.delay

/**
 * Ponte entre as teclas do controle remoto e o player. A MainActivity recebe a tecla ANTES de qualquer view
 * (inclusive WebView/PlayerView com foco) e chama [onToggle] enquanto um player estiver aberto.
 * Só altera a aparência: não toca no player, na URL, no PlaybackGrant nem na sessão.
 */
object PlayerOverlayKeys {
    @Volatile var onToggle: (() -> Unit)? = null
    @Volatile var onCursorToggle: (() -> Unit)? = null
    @Volatile var onCursorKey: ((Int) -> Boolean)? = null
    val keyCodes: Set<Int> = setOf(
        KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_PROG_YELLOW, KeyEvent.KEYCODE_PROG_BLUE,
    )
}

/**
 * Esconde/mostra o seletor "Player ->" que a PÁGINA do JOJO WATCH desenha sobre a transmissão.
 * Roda no documento principal da WebView (mesma origem da página autorizada); não recarrega nada.
 * Usa visibility/opacity (sem mexer no layout) e um MutationObserver para esconder de novo se a página redesenhar.
 * Não consegue alcançar elementos dentro de um iframe de outro domínio (política de mesma origem).
 */
private const val OVERLAY_JS = """
(function (hide, focusIt) {
  var w = window;
  var S = w.__jojoOverlay;
  var norm = function (t) { return (t || '').replace(/\s+/g, ' ').trim(); };
  var re = /^player\s*(->|\u2192|\u203a|\u00bb|:)/i;
  var findTargets = function () {
    var out = [];
    if (!document.body) return out;
    var vw = w.innerWidth || document.documentElement.clientWidth;
    var vh = w.innerHeight || document.documentElement.clientHeight;
    var okBox = function (el) {
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.width <= vw * 0.6 && r.height <= vh * 0.35 && r.top <= vh * 0.4 && r.left >= vw * 0.3;
    };
    var all = document.body.getElementsByTagName('*');
    var cands = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i], tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'VIDEO' || tag === 'OPTION') continue;
      if (el.children.length > 8) continue;
      var txt = norm(el.textContent);
      if (!txt || txt.length > 120 || !re.test(txt)) continue;
      if (okBox(el)) cands.push(el);
    }
    var sels = document.querySelectorAll('select');
    for (var j = 0; j < sels.length; j++) {
      var opts = norm(sels[j].textContent);
      if (/player\s*\d/i.test(opts) && okBox(sels[j])) {
        var host = sels[j].parentElement;
        cands.push(host && re.test(norm(host.textContent)) && okBox(host) ? host : sels[j]);
      }
    }
    cands.forEach(function (el) {
      var inner = cands.some(function (o) { return o !== el && o.contains(el); });
      if (!inner && out.indexOf(el) < 0) out.push(el);
    });
    return out;
  };
  var props = ['visibility', 'opacity', 'pointer-events'];
  var applyHide = function () {
    if (!S.hidden) return;
    findTargets().forEach(function (el) {
      if (el.__jojoHidden) return;
      el.__jojoHidden = true;
      el.__jojoPrev = props.map(function (p) { return el.style.getPropertyValue(p); });
      el.style.setProperty('visibility', 'hidden', 'important');
      el.style.setProperty('opacity', '0', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
      S.nodes.push(el);
    });
  };
  var restore = function () {
    var nodes = S.nodes;
    S.nodes = [];
    nodes.forEach(function (el) {
      props.forEach(function (p, k) {
        var v = el.__jojoPrev ? el.__jojoPrev[k] : '';
        if (v) el.style.setProperty(p, v); else el.style.removeProperty(p);
      });
      el.__jojoHidden = false;
    });
    return nodes;
  };
  if (!S) {
    S = w.__jojoOverlay = { hidden: false, nodes: [], timer: 0 };
    new MutationObserver(function () {
      if (!S.hidden) return;
      clearTimeout(S.timer);
      S.timer = setTimeout(applyHide, 300);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  S.hidden = !!hide;
  if (S.hidden) {
    applyHide();
  } else {
    var back = restore();
    if (focusIt) {
      for (var n = 0; n < back.length; n++) {
        if (!back[n].isConnected) continue;
        var f = back[n].matches('select,button,a[href],input,[tabindex]') ? back[n] : back[n].querySelector('select,button,a[href],input,[tabindex]');
        if (f && f.focus) { f.focus({ preventScroll: true }); break; }
      }
    }
  }
})(__HIDE__, __FOCUS__);
"""

private fun overlayScript(hide: Boolean, focus: Boolean): String =
    OVERLAY_JS.replace("__HIDE__", hide.toString()).replace("__FOCUS__", focus.toString())

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    grant: PlaybackGrant,
    onExit: () -> Unit,
    onHeartbeat: suspend () -> Unit,
    onDeviceRevoked: () -> Unit,
    onSessionExpired: () -> Unit,
    onProgress: (positionMillis: Long, durationMillis: Long) -> Unit = { _, _ -> },
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val wasWindowFullscreen = remember(activity) {
        activity?.window?.attributes?.flags?.and(WindowManager.LayoutParams.FLAG_FULLSCREEN) != 0
    }
    val host = remember(grant.url) { runCatching { java.net.URI(grant.url).host?.lowercase().orEmpty() }.getOrDefault("") }
    val isBilibili = host == "bilibili.tv" || host.endsWith(".bilibili.tv")
    val isOkRu = host == "ok.ru" || host.endsWith(".ok.ru")
    var pageLoading by remember(grant.url) { mutableStateOf(grant.type == "iframe" && !isBilibili) }
    var webError by remember(grant.url) { mutableStateOf("") }
    var webFullscreen by remember(grant.url) { mutableStateOf(false) }

    LaunchedEffect(grant.sessionToken) {
        if (!grant.sessionToken.matches(Regex("^[A-Za-z0-9_-]{43}$"))) return@LaunchedEffect
        while (true) {
            delay(30_000)
            try {
                onHeartbeat()
            } catch (cancelled: kotlinx.coroutines.CancellationException) {
                throw cancelled
            } catch (error: com.jojo.tv.data.ApiException) {
                when (error.status) {
                    401 -> { onDeviceRevoked(); return@LaunchedEffect }
                    410 -> { onSessionExpired(); return@LaunchedEffect }
                    else -> Unit // network/5xx: retry on the next heartbeat
                }
            } catch (_: Exception) {
                // A temporary outage must not tear down a working stream; the server
                // applies its four-minute idle grace and the next pulse will retry.
            }
        }
    }
    // Só controla a aparência. NÃO é chave de nenhum remember do player: alternar não recria ExoPlayer nem WebView.
    var overlaysVisible by remember(grant.sessionToken) { mutableStateOf(true) }
    val cursorEnabled = remember(grant.sessionToken) { mutableStateOf(false) }
    val cursorX = remember(grant.sessionToken) { mutableStateOf(0.5f) }
    val cursorY = remember(grant.sessionToken) { mutableStateOf(0.5f) }
    val overlaysVisibleNow = rememberUpdatedState(overlaysVisible)
    var hintVisible by remember(grant.sessionToken) { mutableStateOf(true) }
    var firstRun by remember(grant.sessionToken) { mutableStateOf(true) }
    val webHolder = remember { arrayOfNulls<WebView>(1) }
    val webRootHolder = remember { arrayOfNulls<FrameLayout>(1) }
    val fullscreenViewHolder = remember { arrayOfNulls<View>(1) }
    val fullscreenCallbackHolder = remember { arrayOfNulls<WebChromeClient.CustomViewCallback>(1) }
    val exitWebFullscreen = {
        val root = webRootHolder[0]
        fullscreenViewHolder[0]?.let { view -> root?.removeView(view) }
        fullscreenViewHolder[0] = null
        webHolder[0]?.let { web ->
            if (root != null && web.parent == null) {
                root.addView(web, FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                ))
            }
            web.visibility = View.VISIBLE
        }
        fullscreenCallbackHolder[0]?.onCustomViewHidden()
        fullscreenCallbackHolder[0] = null
        if (activity != null) {
            if (wasWindowFullscreen) activity.window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        }
        webFullscreen = false
    }
    BackHandler(onBack = { if (webFullscreen) exitWebFullscreen() else onExit() })
    DisposableEffect(grant.url) {
        onDispose {
            fullscreenViewHolder[0]?.let { view -> webRootHolder[0]?.removeView(view) }
            fullscreenCallbackHolder[0]?.onCustomViewHidden()
            fullscreenViewHolder[0] = null
            fullscreenCallbackHolder[0] = null
            webHolder[0]?.let { web ->
                runCatching {
                    (web.parent as? ViewGroup)?.removeView(web)
                    web.stopLoading()
                    web.loadUrl("about:blank")
                    web.removeAllViews()
                    web.destroy()
                }
            }
            webHolder[0] = null
            webRootHolder[0] = null
            if (activity != null) {
                if (wasWindowFullscreen) activity.window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
                else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            }
        }
    }
    DisposableEffect(grant.sessionToken) {
        PlayerOverlayKeys.onToggle = { overlaysVisible = !overlaysVisible }
        PlayerOverlayKeys.onCursorToggle = {
            cursorEnabled.value = !cursorEnabled.value
            if (cursorEnabled.value) overlaysVisible = true
        }
        PlayerOverlayKeys.onCursorKey = { keyCode ->
            if (!cursorEnabled.value || grant.type != "iframe") {
                false
            } else {
                when (keyCode) {
                    KeyEvent.KEYCODE_DPAD_LEFT -> { cursorX.value = (cursorX.value - 0.035f).coerceAtLeast(0f); true }
                    KeyEvent.KEYCODE_DPAD_RIGHT -> { cursorX.value = (cursorX.value + 0.035f).coerceAtMost(1f); true }
                    KeyEvent.KEYCODE_DPAD_UP -> { cursorY.value = (cursorY.value - 0.035f).coerceAtLeast(0f); true }
                    KeyEvent.KEYCODE_DPAD_DOWN -> { cursorY.value = (cursorY.value + 0.035f).coerceAtMost(1f); true }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                        val web = webHolder[0]
                        if (web != null) {
                            val x = (cursorX.value * web.width).coerceIn(1f, (web.width - 1).coerceAtLeast(1).toFloat())
                            val y = (cursorY.value * web.height).coerceIn(1f, (web.height - 1).coerceAtLeast(1).toFloat())
                            val down = SystemClock.uptimeMillis()
                            web.requestFocus()
                            web.requestFocusFromTouch()
                            MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, x, y, 0).also { event ->
                                web.dispatchTouchEvent(event)
                                event.recycle()
                            }
                            MotionEvent.obtain(down, down + 40, MotionEvent.ACTION_UP, x, y, 0).also { event ->
                                web.dispatchTouchEvent(event)
                                event.recycle()
                            }
                        }
                        true
                    }
                    else -> false
                }
            }
        }
        onDispose {
            PlayerOverlayKeys.onToggle = null
            PlayerOverlayKeys.onCursorToggle = null
            PlayerOverlayKeys.onCursorKey = null
        }
    }
    LaunchedEffect(overlaysVisible) {
        if (firstRun) {
            firstRun = false
            delay(6000)
            hintVisible = false
            return@LaunchedEffect
        }
        webHolder[0]?.let { web ->
            if (overlaysVisible) web.requestFocus()
            web.evaluateJavascript(overlayScript(hide = !overlaysVisible, focus = overlaysVisible), null)
        }
        hintVisible = true
        delay(4000)
        hintVisible = false
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
        when (grant.type) {
            "mp4", "file", "hls", "dash" -> {
                val player = remember(grant.url) {
                    ExoPlayer.Builder(context).build().apply {
                        val itemBuilder = MediaItem.Builder().setUri(grant.url)
                        when (grant.type) {
                            "hls" -> itemBuilder.setMimeType("application/x-mpegURL")
                            "dash" -> itemBuilder.setMimeType("application/dash+xml")
                            "mp4" -> itemBuilder.setMimeType("video/mp4")
                            else -> Unit
                        }
                        setMediaItem(itemBuilder.build())
                        if (grant.startPositionMillis > 0L) seekTo(grant.startPositionMillis)
                        playWhenReady = true
                        prepare()
                    }
                }
                DisposableEffect(player) { onDispose { player.release() } }
                LaunchedEffect(player, grant.eventId) {
                    while (true) {
                        delay(10_000L)
                        val duration = player.duration.takeIf { it > 0L } ?: 0L
                        onProgress(player.currentPosition.coerceAtLeast(0L), duration)
                    }
                }
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { viewContext ->
                        PlayerView(viewContext).apply {
                            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                            useController = true
                            isFocusable = true
                            isFocusableInTouchMode = true
                            post { requestFocus() }
                            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                            setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
                            this.player = player
                        }
                    },
                    update = { it.player = player },
                )
            }
            "iframe" -> {
                val host = runCatching { java.net.URI(grant.url).host?.lowercase().orEmpty() }.getOrDefault("")
                if (host.isBlank() || host !in grant.allowedHosts) {
                    androidx.tv.material3.Text(
                        "O provedor não retornou uma autorização de domínio válida. Reprodução bloqueada.",
                        color = Color.White,
                        modifier = Modifier.align(Alignment.Center).padding(36.dp),
                    )
                } else {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { webContext ->
                            val root = FrameLayout(webContext).apply {
                                layoutParams = ViewGroup.LayoutParams(
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                )
                                setBackgroundColor(android.graphics.Color.BLACK)
                            }
                            val web = WebView(webContext).apply {
                                layoutParams = FrameLayout.LayoutParams(
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                )
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                // OK.ru entrega o vídeo por HTML5 e pode usar recursos/cookies de terceiros.
                                settings.mediaPlaybackRequiresUserGesture = false
                                settings.allowFileAccess = false
                                settings.allowContentAccess = false
                                settings.mixedContentMode = if (isOkRu) {
                                    android.webkit.WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                                } else {
                                    android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                }
                                val cookies = android.webkit.CookieManager.getInstance()
                                cookies.setAcceptCookie(true)
                                cookies.setAcceptThirdPartyCookies(this, true)
                                webHolder[0] = this
                                webRootHolder[0] = root
                                webChromeClient = object : WebChromeClient() {
                                    override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                        if (!isBilibili) pageLoading = newProgress < 100
                                    }

                                    override fun onShowCustomView(view: View?, callback: WebChromeClient.CustomViewCallback?) {
                                        if (view == null) {
                                            callback?.onCustomViewHidden()
                                            return
                                        }
                                        if (webFullscreen) exitWebFullscreen()
                                        val container = webRootHolder[0]
                                        if (container == null) {
                                            callback?.onCustomViewHidden()
                                            return
                                        }
                                        (view.parent as? ViewGroup)?.removeView(view)
                                        fullscreenViewHolder[0] = view
                                        fullscreenCallbackHolder[0] = callback
                                        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
                                        this@apply.visibility = View.GONE
                                        container.addView(
                                            view,
                                            FrameLayout.LayoutParams(
                                                ViewGroup.LayoutParams.MATCH_PARENT,
                                                ViewGroup.LayoutParams.MATCH_PARENT,
                                            ),
                                        )
                                        webFullscreen = true
                                    }

                                    override fun onHideCustomView() {
                                        exitWebFullscreen()
                                    }
                                }
                                webViewClient = object : WebViewClient() {
                                    override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                                        if (!isBilibili) {
                                            pageLoading = true
                                            webError = ""
                                        }
                                    }

                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        if (!isBilibili) pageLoading = false
                                        // Mantém o seletor do JOJO WATCH escondido quando a tela limpa está ativa.
                                        if (!overlaysVisibleNow.value) view?.evaluateJavascript(overlayScript(hide = true, focus = false), null)
                                    }

                                    override fun onReceivedError(
                                        view: WebView?,
                                        request: WebResourceRequest?,
                                        error: android.webkit.WebResourceError?,
                                    ) {
                                        if (request?.isForMainFrame == true) {
                                            pageLoading = false
                                            webError = if (isOkRu) {
                                                "O OK.ru não conseguiu carregar este vídeo. Confira a conexão ou tente outra fonte."
                                            } else {
                                                "O provedor não conseguiu carregar o vídeo. Confira a conexão e tente novamente."
                                            }
                                        }
                                    }

                                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                                        val uri = request?.url ?: return true
                                        if (!request.isForMainFrame) return false
                                        val nextHost = uri.host?.lowercase().orEmpty()
                                        val allowed = nextHost in grant.allowedHosts ||
                                            (isOkRu && (nextHost == "ok.ru" || nextHost.endsWith(".ok.ru")))
                                        return uri.scheme != "https" || !allowed
                                    }
                                }
                                loadUrl(grant.url)
                            }
                            root.addView(web)
                            root
                        },
                        update = {
                            webHolder[0]?.let { web ->
                                if (web.url.isNullOrBlank()) web.loadUrl(grant.url)
                            }
                        },
                    )
                }
            }
            else -> androidx.tv.material3.Text("Tipo de player não suportado.", color = Color.White, modifier = Modifier.align(Alignment.Center))
        }
        if (pageLoading && grant.type == "iframe" && !isBilibili && webError.isBlank()) {
            AndroidView(
                modifier = Modifier.align(Alignment.Center).size(42.dp),
                factory = { viewContext -> ProgressBar(viewContext).apply { isIndeterminate = true } },
            )
        }
        if (webError.isNotBlank() && grant.type == "iframe") {
            androidx.tv.material3.Text(
                webError,
                color = Color.White,
                modifier = Modifier.align(Alignment.Center).padding(36.dp)
                    .background(Color(0xDD080812), RoundedCornerShape(12.dp)).padding(20.dp),
            )
        }
        if (overlaysVisible) {
            androidx.tv.material3.Text(
                "JOJO WATCH · ${grant.title}",
                color = Color.White,
                modifier = Modifier.align(Alignment.TopStart).padding(18.dp).background(Color(0x99080812)).padding(horizontal = 14.dp, vertical = 8.dp),
            )
            androidx.tv.material3.Text(
                if (cursorEnabled.value) "⚙ QUALIDADE · CURSOR ATIVO" else "⚙ QUALIDADE",
                color = Color.White,
                modifier = Modifier.align(Alignment.TopEnd).padding(18.dp)
                    .clip(RoundedCornerShape(10.dp)).background(Color(0xCC080812))
                    .clickable { cursorEnabled.value = true }.focusable()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
            )
        }
        if (cursorEnabled.value && grant.type == "iframe") {
            Box(
                Modifier.align(Alignment.TopStart)
                    .offset(x = maxWidth * cursorX.value - 10.dp, y = maxHeight * cursorY.value - 10.dp)
                    .size(20.dp).clip(CircleShape)
                    .background(Color(0xCC00BFFF))
                    .border(2.dp, Color.White, CircleShape),
            )
        }
        if (hintVisible) {
            androidx.tv.material3.Text(
                if (cursorEnabled.value) "CURSOR ATIVO · setas movem · OK clica · AZUL desliga"
                else if (overlaysVisible) "MENU/INFO limpa a tela · AZUL ativa o cursor para fechar avisos e escolher qualidade"
                else "Tela limpa · MENU/INFO mostram os controles · AZUL ativa o cursor",
                color = Color.White,
                fontSize = 14.sp,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 28.dp)
                    .background(Color(0xCC080812), RoundedCornerShape(10.dp)).padding(horizontal = 16.dp, vertical = 9.dp),
            )
        }
    }
}
