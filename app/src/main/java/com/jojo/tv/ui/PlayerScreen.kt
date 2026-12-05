package com.jojo.tv.ui

import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.ProgressBar
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
    val keyCodes: Set<Int> = setOf(KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_PROG_YELLOW)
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
    BackHandler(onBack = onExit)
    val context = LocalContext.current
    val host = remember(grant.url) { runCatching { java.net.URI(grant.url).host?.lowercase().orEmpty() }.getOrDefault("") }
    val isBilibili = host == "bilibili.tv" || host.endsWith(".bilibili.tv")
    var pageLoading by remember(grant.url) { mutableStateOf(grant.type == "iframe" && !isBilibili) }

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
    val overlaysVisibleNow = rememberUpdatedState(overlaysVisible)
    var hintVisible by remember(grant.sessionToken) { mutableStateOf(true) }
    var firstRun by remember(grant.sessionToken) { mutableStateOf(true) }
    val webHolder = remember { arrayOfNulls<WebView>(1) }
    DisposableEffect(grant.sessionToken) {
        PlayerOverlayKeys.onToggle = { overlaysVisible = !overlaysVisible }
        onDispose { PlayerOverlayKeys.onToggle = null }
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
    Box(Modifier.fillMaxSize().background(Color.Black)) {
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
                            WebView(webContext).apply {
                                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                settings.mediaPlaybackRequiresUserGesture = false
                                settings.allowFileAccess = false
                                settings.allowContentAccess = false
                                settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                // Cookies de sessão apenas para os provedores HTTPS permitidos pela fonte.
                                android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                                webHolder[0] = this
                                webViewClient = object : WebViewClient() {
                                    override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                                        if (!isBilibili) pageLoading = true
                                    }
                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        if (!isBilibili) pageLoading = false
                                        // Se a página terminar de carregar com a tela limpa ligada, esconde de novo (não recarrega nada).
                                        if (!overlaysVisibleNow.value) view?.evaluateJavascript(overlayScript(hide = true, focus = false), null)
                                    }

                                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                                        val uri = request?.url ?: return true
                                        if (!request.isForMainFrame) return false
                                        return uri.scheme != "https" || uri.host?.lowercase().orEmpty() !in grant.allowedHosts
                                    }
                                }
                                loadUrl(grant.url)
                            }
                        },
                    )
                }
            }
            else -> androidx.tv.material3.Text("Tipo de player não suportado.", color = Color.White, modifier = Modifier.align(Alignment.Center))
        }
        if (pageLoading && grant.type == "iframe" && !isBilibili) {
            AndroidView(
                modifier = Modifier.align(Alignment.Center).size(42.dp),
                factory = { viewContext -> ProgressBar(viewContext).apply { isIndeterminate = true } },
            )
        }
        if (overlaysVisible) {
            androidx.tv.material3.Text(
                "JOJO WATCH · ${grant.title}",
                color = Color.White,
                modifier = Modifier.align(Alignment.TopStart).padding(18.dp).background(Color(0x99080812)).padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
        if (hintVisible) {
            androidx.tv.material3.Text(
                if (overlaysVisible) "Aperte MENU, INFO ou AMARELO para limpar a tela" else "Tela limpa · aperte MENU, INFO ou AMARELO para mostrar os controles",
                color = Color.White,
                fontSize = 14.sp,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 28.dp)
                    .background(Color(0xCC080812), RoundedCornerShape(10.dp)).padding(horizontal = 16.dp, vertical = 9.dp),
            )
        }
    }
}
