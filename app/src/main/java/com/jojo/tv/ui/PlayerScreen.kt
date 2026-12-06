package com.jojo.tv.ui

import android.app.Activity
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
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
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

/**
 * Alguns players entregam a página antes de montar o elemento HTML5. Tenta iniciar
 * automaticamente o vídeo da própria página; o WebView continua sem extrair URLs.
 */
private const val AUTO_START_VIDEO_JS = """
(function () {
  var w = window;
  var state = w.__jojoAutoPlayState;
  if (state && typeof state.scan === 'function') {
    state.scan();
    return;
  }

  state = {
    scan: null,
    queued: false,
    videoListeners: new WeakSet()
  };
  w.__jojoAutoPlayState = state;

  function isDomain(host, domain) {
    return host === domain || host.endsWith('.' + domain);
  }

  function enableFrameAutoplay(frame) {
    if (!frame || !frame.isConnected) return;
    try {
      frame.setAttribute('allow', 'autoplay; encrypted-media; fullscreen; picture-in-picture');
      frame.setAttribute('allowfullscreen', 'true');
    } catch (_) {}

    var raw = frame.getAttribute('src') || '';
    if (!raw || frame.__jojoAutoplaySource === raw) return;

    var next = raw;
    try {
      var url = new URL(raw, document.baseURI);
      var host = (url.hostname || '').toLowerCase();
      var supported =
        isDomain(host, 'ok.ru') ||
        isDomain(host, 'bilibili.tv') ||
        isDomain(host, 'youtube.com') ||
        isDomain(host, 'youtube-nocookie.com') ||
        host === 'youtu.be' ||
        isDomain(host, 'dailymotion.com') ||
        host === 'dai.ly' ||
        isDomain(host, 'vk.com') ||
        isDomain(host, 'vkvideo.ru') ||
        isDomain(host, 'vk.ru') ||
        isDomain(host, 'youku.com');

      if (supported && url.searchParams.get('autoplay') !== '1') {
        url.searchParams.set('autoplay', '1');
        next = url.href;
      }
    } catch (_) {}

    frame.__jojoAutoplaySource = next;
    if (next !== raw) {
      try { frame.setAttribute('src', next); } catch (_) {}
    }
  }

  function videoSourceKey(video) {
    var parts = [video.currentSrc || '', video.getAttribute('src') || ''];
    var sources = video.querySelectorAll('source');
    for (var i = 0; i < sources.length; i++) {
      parts.push(sources[i].getAttribute('src') || '');
    }
    return parts.join('|');
  }

  function startVideo(video) {
    if (!video || !video.isConnected || video.__jojoHasPlayed) return;
    try {
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('autoplay', '');
      video.setAttribute('playsinline', '');
    } catch (_) {}

    if (!video.paused && video.readyState >= 2) {
      video.__jojoHasPlayed = true;
      return;
    }
    if (video.__jojoPlayPending) return;
    video.__jojoPlayPending = true;

    function clearPending() {
      video.__jojoPlayPending = false;
      if (!video.paused) video.__jojoHasPlayed = true;
    }

    function attemptMutedFallback() {
      var wasMuted = video.muted;
      if (wasMuted) {
        video.__jojoPlayPending = false;
        return;
      }
      try {
        video.muted = true;
        var mutedPromise = video.play();
        if (mutedPromise && typeof mutedPromise.then === 'function') {
          mutedPromise.then(function () {
            clearPending();
            if (!wasMuted) {
              w.setTimeout(function () {
                if (!video.paused) video.muted = false;
              }, 800);
            }
          }).catch(function () {
            video.__jojoPlayPending = false;
          });
        } else {
          w.setTimeout(clearPending, 1000);
        }
      } catch (_) {
        video.__jojoPlayPending = false;
      }
    }

    try {
      var promise = video.play();
      if (promise && typeof promise.then === 'function') {
        promise.then(clearPending).catch(attemptMutedFallback);
      } else {
        w.setTimeout(clearPending, 1000);
      }
    } catch (_) {
      attemptMutedFallback();
    }
  }

  function prepareVideo(video) {
    if (!video || !video.isConnected) return;
    var sourceKey = videoSourceKey(video);
    if (video.__jojoSourceKey !== sourceKey) {
      video.__jojoSourceKey = sourceKey;
      video.__jojoHasPlayed = false;
      video.__jojoPlayPending = false;
    }

    if (!state.videoListeners.has(video)) {
      state.videoListeners.add(video);
      video.addEventListener('emptied', function () {
        video.__jojoHasPlayed = false;
        video.__jojoPlayPending = false;
      });
      video.addEventListener('loadstart', function () {
        video.__jojoHasPlayed = false;
        video.__jojoPlayPending = false;
      });
      video.addEventListener('loadedmetadata', function () { startVideo(video); });
      video.addEventListener('loadeddata', function () { startVideo(video); });
      video.addEventListener('canplay', function () { startVideo(video); });
      video.addEventListener('playing', function () {
        video.__jojoHasPlayed = true;
        video.__jojoPlayPending = false;
      });
    }
    startVideo(video);
  }

  function scan() {
    if (!document.documentElement) return;
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) enableFrameAutoplay(frames[i]);

    var videos = document.querySelectorAll('video');
    for (var j = 0; j < videos.length; j++) prepareVideo(videos[j]);
  }

  function scheduleScan() {
    if (state.queued) return;
    state.queued = true;
    w.setTimeout(function () {
      state.queued = false;
      scan();
    }, 120);
  }

  state.scan = scan;

  // Continua observando a página inteira: uma troca posterior do seletor também
  // reativa o autoplay, sem reiniciar um vídeo que a pessoa pausou manualmente.
  if (document.documentElement && typeof MutationObserver !== 'undefined') {
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        if (records[i].type === 'childList' || records[i].attributeName === 'src') {
          scheduleScan();
          return;
        }
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src']
    });
  }

  document.addEventListener('change', scheduleScan, true);
  document.addEventListener('load', function (event) {
    if (event.target && event.target.tagName === 'IFRAME') enableFrameAutoplay(event.target);
    scheduleScan();
  }, true);
  document.addEventListener('loadedmetadata', function (event) {
    if (event.target && event.target.tagName === 'VIDEO') startVideo(event.target);
  }, true);
  document.addEventListener('canplay', function (event) {
    if (event.target && event.target.tagName === 'VIDEO') startVideo(event.target);
  }, true);
  w.addEventListener('pageshow', scheduleScan);

  scan();
})();
"""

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
    var nativeError by remember(grant.url) { mutableStateOf("") }
    var nativeBuffering by remember(grant.url) { mutableStateOf(true) }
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
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(C.USAGE_MEDIA)
                                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                                .build(),
                            true,
                        )
                        setHandleAudioBecomingNoisy(true)
                        val itemBuilder = MediaItem.Builder().setUri(grant.url)
                        when (grant.type) {
                            "hls" -> itemBuilder.setMimeType("application/x-mpegURL")
                            "dash" -> itemBuilder.setMimeType("application/dash+xml")
                            "mp4" -> itemBuilder.setMimeType("video/mp4")
                            else -> Unit
                        }
                        setMediaItem(itemBuilder.build())
                        if (grant.startPositionMillis > 0L) seekTo(grant.startPositionMillis)
                        prepare()
                        playWhenReady = true
                        play()
                    }
                }
                DisposableEffect(player) {
                    val listener = object : Player.Listener {
                        override fun onPlaybackStateChanged(playbackState: Int) {
                            nativeBuffering = playbackState == Player.STATE_BUFFERING ||
                                playbackState == Player.STATE_IDLE
                            when (playbackState) {
                                Player.STATE_READY -> {
                                    nativeError = ""
                                    nativeBuffering = false
                                    // Reassert play after the media becomes ready. This is important
                                    // for live playlists that report READY after the initial buffer.
                                    if (!player.isPlaying && player.playWhenReady) player.play()
                                }
                                Player.STATE_ENDED -> {
                                    nativeBuffering = false
                                    nativeError = "A transmissão terminou."
                                }
                            }
                        }

                        override fun onPlayerError(error: PlaybackException) {
                            nativeBuffering = false
                            nativeError = error.localizedMessage
                                ?: error.cause?.localizedMessage
                                ?: "O player não conseguiu iniciar esta transmissão."
                        }
                    }
                    player.addListener(listener)
                    onDispose {
                        player.removeListener(listener)
                        player.release()
                    }
                }
                LaunchedEffect(player) {
                    // Alguns aparelhos TV perdem o primeiro comando durante a abertura da tela.
                    delay(350)
                    if (player.playbackState == Player.STATE_IDLE) player.prepare()
                    player.playWhenReady = true
                    player.play()
                }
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
                            setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                            keepScreenOn = true
                            this.player = player
                        }
                    },
                    update = { it.player = player },
                )
                if (nativeBuffering && nativeError.isBlank()) {
                    AndroidView(
                        modifier = Modifier.align(Alignment.Center).size(42.dp),
                        factory = { viewContext -> ProgressBar(viewContext).apply { isIndeterminate = true } },
                    )
                }
                if (nativeError.isNotBlank()) {
                    androidx.tv.material3.Text(
                        nativeError,
                        color = Color.White,
                        modifier = Modifier.align(Alignment.Center).padding(36.dp)
                            .background(Color(0xDD080812), RoundedCornerShape(12.dp)).padding(20.dp),
                    )
                }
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
                                settings.cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
                                // Os players de transmissão usam HTML5; permitir autoplay é essencial
                                // porque o clique do controle remoto acontece antes de abrir esta WebView.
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
                                        view?.requestFocus()
                                        // O player pode inserir o <video> depois do carregamento principal.
                                        view?.let { web ->
                                            web.evaluateJavascript(AUTO_START_VIDEO_JS, null)
                                            web.postDelayed({
                                                web.evaluateJavascript(AUTO_START_VIDEO_JS, null)
                                            }, 900)
                                            web.postDelayed({
                                                web.evaluateJavascript(AUTO_START_VIDEO_JS, null)
                                            }, 2200)
                                        }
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
                                post { requestFocus() }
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
