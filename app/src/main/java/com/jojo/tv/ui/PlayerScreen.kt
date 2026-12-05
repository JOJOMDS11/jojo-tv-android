package com.jojo.tv.ui

import android.graphics.Bitmap
import android.view.KeyEvent
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import android.widget.SeekBar
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.jojo.tv.data.PlaybackGrant
import kotlinx.coroutines.delay
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Menu/Info/Amarelo mostram ou escondem a camada de informações/controles do JOJO Player.
 * A tela dedicada do Bilibili continua sem controles JOJO adicionais.
 */
object PlayerOverlayKeys {
    @Volatile var onToggle: (() -> Unit)? = null
    val keyCodes: Set<Int> = setOf(KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_PROG_YELLOW)
}

/** Esconde apenas o seletor "Player ->" desenhado pela página JOJO WATCH. */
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
  if (S.hidden) applyHide();
  else {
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

/** Busca o elemento HTML5 de vídeo também em iframes de mesma origem. Iframes de outro domínio permanecem isolados. */
private const val WEB_MEDIA_STATUS_JS = """
(function () {
  function locate(win, depth) {
    if (depth > 4) return null;
    try {
      var video = win.document.querySelector('video');
      if (video) return video;
      var frames = win.document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        try {
          var found = locate(frames[i].contentWindow, depth + 1);
          if (found) return found;
        } catch (e) {}
      }
    } catch (e) {}
    return null;
  }
  var v = locate(window, 0);
  if (!v) return JSON.stringify({found:false});
  return JSON.stringify({
    found:true,
    position:(v.currentTime || 0),
    duration:(isFinite(v.duration) ? v.duration : 0),
    paused:!!v.paused,
    ready:(v.readyState || 0),
    seeking:!!v.seeking
  });
})()
"""

private fun webMediaCommand(command: String, targetSeconds: Float = 0f): String {
    val target = targetSeconds.coerceAtLeast(0f)
    return """
(function () {
  function locate(win, depth) {
    if (depth > 4) return null;
    try {
      var video = win.document.querySelector('video');
      if (video) return video;
      var frames = win.document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        try {
          var found = locate(frames[i].contentWindow, depth + 1);
          if (found) return found;
        } catch (e) {}
      }
    } catch (e) {}
    return null;
  }
  var v = locate(window, 0);
  if (!v) return false;
  try {
    if ('$command' === 'toggle') {
      if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function(){}); }
      else v.pause();
      return true;
    }
    if ('$command' === 'seek') {
      if (!isFinite(v.duration) || v.duration <= 0) return false;
      v.currentTime = Math.max(0, Math.min(v.duration, $target));
      return true;
    }
  } catch (e) {}
  return false;
})()
""".trimIndent()
}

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
    val webHolder = remember(grant.url) { arrayOfNulls<WebView>(1) }
    val host = remember(grant.url) { runCatching { java.net.URI(grant.url).host?.lowercase().orEmpty() }.getOrDefault("") }
    val isBilibili = host == "bilibili.tv" || host.endsWith(".bilibili.tv")
    val isIframe = grant.type == "iframe"

    var hudVisible by remember(grant.sessionToken) { mutableStateOf(true) }
    var controllerVisible by remember(grant.url) { mutableStateOf(true) }
    var pageLoading by remember(grant.url) { mutableStateOf(isIframe && !isBilibili) }
    var mediaBuffering by remember(grant.url) { mutableStateOf(false) }
    var firstMediaTimedOut by remember(grant.url) { mutableStateOf(false) }
    var mediaFound by remember(grant.url) { mutableStateOf(false) }
    var mediaPosition by remember(grant.url) { mutableStateOf(0f) }
    var mediaDuration by remember(grant.url) { mutableStateOf(0f) }
    var mediaPaused by remember(grant.url) { mutableStateOf(false) }
    var mediaAccessible by remember(grant.url) { mutableStateOf(false) }
    var webError by remember(grant.url) { mutableStateOf("") }
    var scrubbing by remember(grant.url) { mutableStateOf(false) }
    var scrubPosition by remember(grant.url) { mutableStateOf(0f) }
    var hintVisible by remember(grant.sessionToken) { mutableStateOf(true) }
    val controllerFocus = remember(grant.url) { FocusRequester() }
    val overlaysVisibleNow = rememberUpdatedState(hudVisible)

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
                    else -> Unit
                }
            } catch (_: Exception) {
                // Uma oscilação de rede não derruba uma transmissão que já está funcionando.
            }
        }
    }

    DisposableEffect(grant.sessionToken, isIframe, isBilibili) {
        PlayerOverlayKeys.onToggle = {
            hudVisible = !hudVisible
            if (isIframe && !isBilibili) controllerVisible = !controllerVisible
        }
        onDispose { PlayerOverlayKeys.onToggle = null }
    }

    LaunchedEffect(hudVisible, grant.url) {
        if (!isBilibili) {
            webHolder[0]?.evaluateJavascript(overlayScript(hide = !hudVisible, focus = hudVisible), null)
        }
    }

    // Os controles aparecem no início, somem depois de alguns segundos e voltam com MENU/INFO/AMARELO.
    LaunchedEffect(controllerVisible, grant.url) {
        if (!isIframe || isBilibili || !controllerVisible) return@LaunchedEffect
        runCatching { controllerFocus.requestFocus() }
        delay(9_000)
        controllerVisible = false
        webHolder[0]?.requestFocus()
    }

    LaunchedEffect(grant.url, isBilibili) {
        if (!isIframe || isBilibili) return@LaunchedEffect
        delay(30_000)
        firstMediaTimedOut = true
    }

    // A WebView reporta tempo, duração e estado do HTML5 video quando o provedor expõe esses dados.
    LaunchedEffect(grant.url, isBilibili) {
        if (!isIframe || isBilibili) return@LaunchedEffect
        while (true) {
            delay(900)
            webHolder[0]?.evaluateJavascript(WEB_MEDIA_STATUS_JS) { raw ->
                val payload = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull()
                val status = payload?.let { runCatching { JSONObject(it) }.getOrNull() }
                if (status == null) {
                    mediaFound = false
                    mediaBuffering = false
                } else {
                    val found = status.optBoolean("found")
                    mediaFound = found
                    mediaAccessible = found
                    if (found) {
                        mediaPosition = status.optDouble("position", 0.0).toFloat().coerceAtLeast(0f)
                        mediaDuration = status.optDouble("duration", 0.0).toFloat().coerceAtLeast(0f)
                        mediaPaused = status.optBoolean("paused", false)
                        val ready = status.optInt("ready", 0)
                        val seeking = status.optBoolean("seeking", false)
                        mediaBuffering = !mediaPaused && (ready < 3 || seeking)
                        if (ready >= 3) firstMediaTimedOut = true
                        val durationMs = (mediaDuration * 1000f).toLong()
                        if (durationMs > 0L) onProgress((mediaPosition * 1000f).toLong().coerceAtLeast(0L), durationMs)
                    } else {
                        mediaBuffering = false
                    }
                }
            }
        }
    }

    LaunchedEffect(controllerVisible) {
        if (controllerVisible) {
            hintVisible = true
            delay(5_000)
            hintVisible = false
        }
    }

    fun sendFallbackKey(keyCode: Int) {
        val web = webHolder[0] ?: return
        web.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
        web.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
    }

    fun runWebCommand(command: String, target: Float = 0f, fallbackKey: Int) {
        val web = webHolder[0] ?: return
        web.evaluateJavascript(webMediaCommand(command, target)) { result ->
            if (result != "true") sendFallbackKey(fallbackKey)
        }
    }

    fun seekWebTo(target: Float) {
        val safeTarget = target.coerceAtLeast(0f)
        runWebCommand("seek", safeTarget, if (safeTarget >= mediaPosition) KeyEvent.KEYCODE_DPAD_RIGHT else KeyEvent.KEYCODE_DPAD_LEFT)
    }

    // SeekBar é criada uma única vez pela AndroidView; estes estados atualizados evitam
    // que o listener nativo retenha a duração/posição da primeira composição.
    val latestMediaDuration = rememberUpdatedState(mediaDuration)
    val latestSeekWebTo = rememberUpdatedState<(Float) -> Unit> { target -> seekWebTo(target) }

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
                        delay(5_000L)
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
                                settings.javaScriptCanOpenWindowsAutomatically = false
                                settings.setSupportMultipleWindows(false)
                                android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                                webHolder[0] = this
                                webChromeClient = object : WebChromeClient() {
                                    override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                        if (!isBilibili) pageLoading = newProgress < 100
                                    }
                                }
                                webViewClient = object : WebViewClient() {
                                    override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                        if (!isBilibili) {
                                            pageLoading = true
                                            webError = ""
                                        }
                                    }

                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        if (!isBilibili) pageLoading = false
                                        if (!isBilibili && !overlaysVisibleNow.value) {
                                            view?.evaluateJavascript(overlayScript(hide = true, focus = false), null)
                                        }
                                    }

                                    override fun onReceivedError(
                                        view: WebView?,
                                        request: WebResourceRequest?,
                                        error: WebResourceError?,
                                    ) {
                                        if (!isBilibili && request?.isForMainFrame == true) {
                                            pageLoading = false
                                            webError = "O provedor não conseguiu carregar o vídeo. Verifique a conexão e tente novamente."
                                        }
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
                        update = { web ->
                            if (web.url.isNullOrBlank()) web.loadUrl(grant.url)
                        },
                    )
                }
            }
            else -> androidx.tv.material3.Text("Tipo de player não suportado.", color = Color.White, modifier = Modifier.align(Alignment.Center))
        }

        val showWebLoading = isIframe && !isBilibili &&
            (pageLoading || mediaBuffering || (!mediaFound && !firstMediaTimedOut))
        if (showWebLoading && webError.isBlank()) {
            Column(
                Modifier.align(Alignment.Center)
                    .background(Color(0xCC080812), RoundedCornerShape(16.dp))
                    .padding(horizontal = 28.dp, vertical = 22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                AndroidView(
                    modifier = Modifier.size(46.dp),
                    factory = { viewContext ->
                        ProgressBar(viewContext).apply { isIndeterminate = true }
                    },
                )
                androidx.tv.material3.Text(
                    when {
                        pageLoading -> "Carregando o player ${grant.title}…"
                        mediaBuffering -> "Carregando o vídeo…"
                        else -> "Conectando ao vídeo…"
                    },
                    color = Color.White,
                    fontSize = 15.sp,
                )
            }
        }
        if (webError.isNotBlank()) {
            androidx.tv.material3.Text(
                webError,
                color = Color.White,
                modifier = Modifier.align(Alignment.Center)
                    .background(Color(0xDD401020), RoundedCornerShape(12.dp))
                    .padding(20.dp),
            )
        }

        if (isIframe && !isBilibili && controllerVisible) {
            Column(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                    .background(Color(0xE6100D1B), RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                    .padding(horizontal = 28.dp, vertical = 18.dp),
                verticalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    androidx.tv.material3.Text(
                        if (mediaAccessible) "CONTROLES JOJO · VÍDEO" else "CONTROLES JOJO · PLAYER EXTERNO",
                        color = Color(0xFF26D8E8),
                        fontSize = 12.sp,
                    )
                    androidx.tv.material3.Text(
                        if (mediaDuration > 0f) "${formatPlayerTime(mediaPosition.toLong())} / ${formatPlayerTime(mediaDuration.toLong())}"
                        else "Tempo do provedor indisponível",
                        color = Color.White,
                        fontSize = 12.sp,
                    )
                }
                AndroidView(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                    factory = { viewContext ->
                        SeekBar(viewContext).apply {
                            max = 1000
                            isFocusable = true
                            isFocusableInTouchMode = true
                            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                                override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                                    val duration = latestMediaDuration.value
                                    if (fromUser && duration > 0f) {
                                        scrubbing = true
                                        scrubPosition = duration * progress / 1000f
                                    }
                                }
                                override fun onStartTrackingTouch(seekBar: SeekBar?) { scrubbing = true }
                                override fun onStopTrackingTouch(seekBar: SeekBar?) {
                                    val duration = latestMediaDuration.value
                                    if (duration > 0f) {
                                        val target = duration * (seekBar?.progress ?: 0) / 1000f
                                        latestSeekWebTo.value(target)
                                    }
                                    scrubbing = false
                                }
                            })
                        }
                    },
                    update = { seekBar ->
                        seekBar.isEnabled = mediaDuration > 0f
                        if (!scrubbing && mediaDuration > 0f) {
                            seekBar.progress = ((mediaPosition / mediaDuration) * 1000f).toInt().coerceIn(0, 1000)
                        } else if (mediaDuration <= 0f) {
                            seekBar.progress = 0
                        }
                    },
                )
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    WebPlayerButton("⏪ 10 SEG", onClick = { seekWebTo((mediaPosition - 10f).coerceAtLeast(0f)) })
                    WebPlayerButton(
                        if (mediaPaused) "▶ RETOMAR" else "Ⅱ PAUSAR",
                        focusRequester = controllerFocus,
                        onClick = { runWebCommand("toggle", fallbackKey = KeyEvent.KEYCODE_SPACE) },
                    )
                    WebPlayerButton("⏩ 10 SEG", onClick = {
                        val target = if (mediaDuration > 0f) (mediaPosition + 10f).coerceAtMost(mediaDuration) else mediaPosition + 10f
                        seekWebTo(target)
                    })
                    WebPlayerButton("FECHAR PLAYER", onClick = onExit)
                }
                if (!mediaAccessible) {
                    androidx.tv.material3.Text(
                        "Use ◀/▶ para tentar avançar no player do provedor; o controle de tempo aparece quando o vídeo expõe a duração.",
                        color = Color(0xFFB8B2C8),
                        fontSize = 11.sp,
                    )
                }
            }
        }

        if (hudVisible) {
            androidx.tv.material3.Text(
                "JOJO WATCH · ${grant.title}",
                color = Color.White,
                modifier = Modifier.align(Alignment.TopStart).padding(18.dp)
                    .background(Color(0x99080812)).padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
        if (hintVisible && hudVisible) {
            androidx.tv.material3.Text(
                if (controllerVisible && isIframe && !isBilibili) "MENU / INFO / AMARELO: mostrar ou esconder controles"
                else "Tela limpa · MENU, INFO ou AMARELO para mostrar os controles",
                color = Color.White,
                fontSize = 14.sp,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 28.dp)
                    .background(Color(0xCC080812), RoundedCornerShape(10.dp)).padding(horizontal = 16.dp, vertical = 9.dp),
            )
        }
    }

    DisposableEffect(grant.url) {
        onDispose {
            webHolder[0]?.let { web ->
                runCatching {
                    web.stopLoading()
                    web.loadUrl("about:blank")
                    web.removeAllViews()
                    web.destroy()
                }
            }
            webHolder[0] = null
        }
    }
}

@Composable
private fun WebPlayerButton(
    label: String,
    modifier: Modifier = Modifier,
    focusRequester: FocusRequester? = null,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val focusModifier = if (focusRequester != null) modifier.focusRequester(focusRequester) else modifier
    Box(
        focusModifier
            .onFocusChanged { focused = it.isFocused }
            .clickable(onClick = onClick)
            .focusable()
            .background(if (focused) Color(0xFFE9C349) else Color(0xFF28223A), RoundedCornerShape(10.dp))
            .border(2.dp, if (focused) Color(0xFF26D8E8) else Color(0xFF51465F), RoundedCornerShape(10.dp))
            .padding(horizontal = 16.dp, vertical = 11.dp),
        contentAlignment = Alignment.Center,
    ) {
        androidx.tv.material3.Text(
            label,
            color = if (focused) Color(0xFF080812) else Color.White,
            fontSize = 12.sp,
        )
    }
}

private fun formatPlayerTime(seconds: Long): String {
    val safe = seconds.coerceAtLeast(0L)
    val hours = safe / 3600L
    val minutes = (safe % 3600L) / 60L
    val remainder = safe % 60L
    return if (hours > 0L) "%d:%02d:%02d".format(hours, minutes, remainder)
    else "%02d:%02d".format(minutes, remainder)
}
