package com.jojo.tv.ui

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.media.AudioManager
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.RenderProcessGoneDetail
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.media3.common.AudioAttributes
import androidx.media3.common.VideoSize
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.datasource.okhttp.OkHttpDataSource
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import java.io.IOException
import java.util.concurrent.TimeUnit
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.jojo.tv.data.PlaybackGrant
import com.jojo.tv.data.OkRuStreamResolver
import kotlinx.coroutines.delay
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * Ponte entre as teclas do controle remoto e o player. A MainActivity recebe a tecla ANTES de qualquer view
 * (inclusive WebView/PlayerView com foco) e chama [onToggle] enquanto um player estiver aberto.
 * Só altera a aparência: não toca no player, na URL, no PlaybackGrant nem na sessão.
 */
object PlayerOverlayKeys {
    @Volatile var onToggle: (() -> Unit)? = null
    val keyCodes: Set<Int> = setOf(KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_PROG_YELLOW)
}

/** Cursor virtual para clicar em controles dentro de players incorporados na WebView. */
object PlayerCursorKeys {
    @Volatile var onKey: ((KeyEvent) -> Boolean)? = null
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
  var S = w.__jojoOverlay || (w.__jojoOverlay = { hidden: false, nodes: [] });
  var norm = function (t) { return (t || '').replace(/\s+/g, ' ').trim(); };
  var re = /^player\s*(->|\u2192|\u203a|\u00bb|:)/i;
  var props = ['visibility', 'opacity', 'pointer-events'];

  function okBox(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    var vw = w.innerWidth || document.documentElement.clientWidth;
    var vh = w.innerHeight || document.documentElement.clientHeight;
    return r.width > 0 && r.height > 0 && r.width <= vw * 0.6 &&
      r.height <= vh * 0.35 && r.top <= vh * 0.4 && r.left >= vw * 0.3;
  }

  function findTargets(root) {
    var out = [], candidates = [];
    function inspect(el) {
      if (!el || el.nodeType !== 1) return;
      var tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' ||
          tag === 'VIDEO' || tag === 'OPTION' || el.children.length > 8) return;
      var txt = norm(el.textContent);
      if (txt && txt.length <= 120 && re.test(txt) && okBox(el)) candidates.push(el);
    }
    inspect(root);
    if (root && root.querySelectorAll) {
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) inspect(all[i]);
      var sels = root.querySelectorAll('select');
      for (var j = 0; j < sels.length; j++) {
        if (/player\s*\d/i.test(norm(sels[j].textContent)) && okBox(sels[j])) {
          var host = sels[j].parentElement;
          if (host && re.test(norm(host.textContent)) && okBox(host)) candidates.push(host);
          else candidates.push(sels[j]);
        }
      }
    }
    candidates.forEach(function (el) {
      var inner = candidates.some(function (other) { return other !== el && other.contains(el); });
      if (!inner && out.indexOf(el) < 0) out.push(el);
    });
    return out;
  }

  function applyHide(root) {
    if (!S.hidden || !root) return;
    findTargets(root).forEach(function (el) {
      if (el.__jojoHidden) return;
      el.__jojoHidden = true;
      el.__jojoPrev = props.map(function (prop) { return el.style.getPropertyValue(prop); });
      el.style.setProperty('visibility', 'hidden', 'important');
      el.style.setProperty('opacity', '0', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
      S.nodes.push(el);
    });
  }

  function restore() {
    var nodes = S.nodes || [];
    S.nodes = [];
    nodes.forEach(function (el) {
      props.forEach(function (prop, index) {
        var value = el.__jojoPrev ? el.__jojoPrev[index] : '';
        if (value) el.style.setProperty(prop, value);
        else el.style.removeProperty(prop);
      });
      el.__jojoHidden = false;
    });
    return nodes;
  }

  S.hidden = !!hide;
  if (S.hidden) {
    // Busca uma vez ao abrir/alternar o player. Não acompanha mutações do DOM durante o vídeo.
    applyHide(document.body);
  } else {
    var back = restore();
    if (focusIt) {
      for (var n = 0; n < back.length; n++) {
        if (!back[n].isConnected) continue;
        var target = back[n].matches('select,button,a[href],input,[tabindex]')
          ? back[n]
          : back[n].querySelector('select,button,a[href],input,[tabindex]');
        if (target && target.focus) {
          target.focus({ preventScroll: true });
          break;
        }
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

  function isElement(node) {
    return !!node && node.nodeType === 1;
  }

  function allowFrame(frame) {
    if (!frame || frame.__jojoAutoplayAllowed) return;
    try {
      frame.setAttribute('allow', 'autoplay; encrypted-media; fullscreen; picture-in-picture');
      frame.setAttribute('allowfullscreen', 'true');
      frame.__jojoAutoplayAllowed = true;
    } catch (_) {}
    // Não altera o src do iframe: recarregar uma transmissão que já abriu
    // pode duplicar a sessão do provedor e causar travamentos.
  }

  function sourceKey(video) {
    var parts = [video.getAttribute('src') || ''];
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

    function mutedFallback() {
      var wasMuted = video.muted;
      if (wasMuted) {
        video.__jojoPlayPending = false;
        return;
      }
      try {
        video.muted = true;
        var fallback = video.play();
        if (fallback && typeof fallback.then === 'function') {
          fallback.then(function () {
            clearPending();
            w.setTimeout(function () {
              if (!wasMuted && !video.paused) video.muted = false;
            }, 800);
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
      var attempt = video.play();
      if (attempt && typeof attempt.then === 'function') {
        attempt.then(clearPending).catch(mutedFallback);
      } else {
        w.setTimeout(clearPending, 1000);
      }
    } catch (_) {
      mutedFallback();
    }
  }

  function prepareVideo(video) {
    if (!video || !video.isConnected) return;
    var key = sourceKey(video);
    if (video.__jojoSourceKey !== key) {
      video.__jojoSourceKey = key;
      video.__jojoHasPlayed = false;
      video.__jojoPlayPending = false;
    }

    if (!video.__jojoAutoplayListeners) {
      video.__jojoAutoplayListeners = true;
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

  function scanNode(node) {
    if (!isElement(node)) return;
    if (node.tagName === 'IFRAME') allowFrame(node);
    if (node.tagName === 'VIDEO') prepareVideo(node);

    if (node.querySelectorAll) {
      var media = node.querySelectorAll('iframe,video');
      for (var i = 0; i < media.length; i++) {
        if (media[i].tagName === 'IFRAME') allowFrame(media[i]);
        else prepareVideo(media[i]);
      }
    }
  }

  function scan(root) {
    scanNode(root || document.documentElement);
  }

  if (state && typeof state.scan === 'function') {
    state.scan(document.documentElement);
    return;
  }

  var queued = false;
  var pendingNodes = [];
  function scheduleNodes(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!isElement(node)) continue;
      var isMedia = node.tagName === 'IFRAME' || node.tagName === 'VIDEO';
      var hasMedia = isMedia || (node.querySelector && node.querySelector('iframe,video'));
      if (hasMedia && pendingNodes.indexOf(node) < 0) pendingNodes.push(node);
    }
    if (queued || !pendingNodes.length) return;
    queued = true;
    w.setTimeout(function () {
      queued = false;
      var batch = pendingNodes;
      pendingNodes = [];
      for (var i = 0; i < batch.length; i++) scanNode(batch[i]);
    }, 180);
  }

  state = { scan: scan };
  w.__jojoAutoPlayState = state;

  if (document.documentElement && typeof MutationObserver !== 'undefined') {
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var record = records[i];
        if (record.type === 'childList') {
          scheduleNodes(record.addedNodes);
        } else if (record.type === 'attributes') {
          var target = record.target;
          if (target.tagName === 'IFRAME') allowFrame(target);
          else if (target.tagName === 'VIDEO') prepareVideo(target);
          else if (target.tagName === 'SOURCE' && target.parentElement && target.parentElement.tagName === 'VIDEO') {
            prepareVideo(target.parentElement);
          }
        }
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  document.addEventListener('change', function (event) {
    if (event.target && event.target.tagName === 'SELECT') scan(document.documentElement);
  }, true);
  document.addEventListener('load', function (event) {
    if (event.target && event.target.tagName === 'IFRAME') allowFrame(event.target);
  }, true);
  w.addEventListener('pageshow', function () { scan(document.documentElement); });

  scan(document.documentElement);
})();
"""

/**
 * Controle remoto para players HTML5 da página (OK.ru etc.): play/pausa e avançar/voltar no <video> da própria página.
 * Só funciona quando o <video> está no documento principal da WebView (caso do embed do OK.ru);
 * iframe de outro domínio não aceita script (política de mesma origem).
 */
private const val TRANSPORT_JS = """
(function (cmd, arg) {
  // Search the top document, open shadow roots, and same-origin frames. Cross-origin
  // frames are reported by diag(), but are deliberately not pierced.
  if (cmd === 'info') {
    var cv = window.__jojoTransportVideo;
    if (cv && cv.isConnected && cv.getBoundingClientRect().width >= 80) {
      return 'info:' + Math.round(cv.currentTime || 0) + ':' + (isFinite(cv.duration) ? Math.round(cv.duration) : 0) + ':' + (cv.paused ? 1 : 0) + ':' + cv.readyState;
    }
  }
  function visibleVideo(v) {
    if (!v || !v.isConnected) return false;
    var rect = v.getBoundingClientRect(), doc = v.ownerDocument || document;
    var view = doc.defaultView || window, style;
    try { style = view.getComputedStyle(v); } catch (_) { return false; }
    return rect.width >= 80 && rect.height >= 45 &&
      style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0;
  }
  function runOnVideo(v) {
    var go = function () {
      try {
        v.__jojoPlayError = '';
        var p = v.play();
        if (p && p.catch) p.catch(function (e) { v.__jojoPlayError = e && e.name ? e.name : 'play rejected'; });
        return 'play-requested';
      } catch (e) {
        v.__jojoPlayError = e && e.name ? e.name : 'play error';
        return 'play-error';
      }
    };
    try {
      if (cmd === 'state') return v.paused ? 'paused' : 'playing';
      if (cmd === 'info') return 'info:' + Math.round(v.currentTime || 0) + ':' + (isFinite(v.duration) ? Math.round(v.duration) : 0) + ':' + (v.paused ? 1 : 0) + ':' + v.readyState;
      if (cmd === 'toggle') { if (v.paused) return go(); v.pause(); return 'pause-requested'; }
      if (cmd === 'play') return go();
      if (cmd === 'pause') { v.pause(); return 'pause-requested'; }
      if (cmd === 'seek') {
        var d = v.duration;
        var t = (v.currentTime || 0) + arg;
        if (isFinite(d) && d > 0) t = Math.min(Math.max(0, t), Math.max(0, d - 1)); else t = Math.max(0, t);
        v.currentTime = t;
        return 'seek-requested:' + Math.round(t) + ':' + (isFinite(d) ? Math.round(d) : 0);
      }
    } catch (e) { return 'err'; }
    return 'none';
  }

  // Depois que o vídeo principal é identificado, não volta a percorrer todo o DOM
  // em cada comando de play/estado/seek. No OK.ru, tenta primeiro a lista curta de <video>.
  if (cmd !== 'diag' && /(^|\.)ok\.ru$/i.test(location.hostname)) {
    var cachedVideo = window.__jojoTransportVideo;
    if (visibleVideo(cachedVideo)) return runOnVideo(cachedVideo);
    var directVideos = document.querySelectorAll('video');
    var directChoice = null, directBest = -1e12;
    for (var dv = 0; dv < directVideos.length; dv++) {
      var candidate = directVideos[dv], rect = candidate.getBoundingClientRect();
      if (!visibleVideo(candidate)) continue;
      var area = rect.width * rect.height;
      var duration = isFinite(candidate.duration) ? candidate.duration : 0;
      var score = Math.min(area / 1000, 5000) + Math.min(duration, 36000) +
        (candidate.readyState > 0 ? 80 : 0) + (candidate.currentSrc ? 120 : 0) +
        (candidate.videoWidth > 0 && candidate.videoHeight > 0 ? 500 : 0) + (!candidate.paused ? 1000 : 0);
      if (duration > 0 && duration < 5) score -= 50000;
      if (score > directBest) { directBest = score; directChoice = candidate; }
    }
    if (directChoice) {
      window.__jojoTransportVideo = directChoice;
      return runOnVideo(directChoice);
    }
  }

  var videos = [], frames = [], shadowCount = 0, roots = [{ root: document, label: 'top' }], seen = [];
  while (roots.length && roots.length < 40) {
    var entry = roots.shift(), root = entry.root;
    if (!root || seen.indexOf(root) >= 0) continue;
    seen.push(root);
    var found = root.querySelectorAll ? root.querySelectorAll('video,iframe,*') : [];
    for (var i = 0; i < found.length; i++) {
      var el = found[i];
      if (el.tagName === 'VIDEO') videos.push({ video: el, label: entry.label });
      if (el.tagName === 'IFRAME') {
        var src = el.getAttribute('src') || '';
        frames.push({ src: src, rect: el.getBoundingClientRect() });
        try {
          if (el.contentDocument && el.contentDocument.documentElement) {
            roots.push({ root: el.contentDocument, label: entry.label + '/frame' + frames.length });
          }
        } catch (_) { /* cross-origin frame */ }
      }
      if (el.shadowRoot) {
        shadowCount++;
        roots.push({ root: el.shadowRoot, label: entry.label + '/shadow' + shadowCount });
      }
    }
  }
  var visible = function (v) {
    var r = v.getBoundingClientRect(), w = v.ownerDocument.defaultView;
    var s = w.getComputedStyle(v);
    return r.width >= 80 && r.height >= 45 && s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity || 1) > 0;
  };
  var selected = -1, best = -1e12;
  for (var j = 0; j < videos.length; j++) {
    var candidate = videos[j].video, rect = candidate.getBoundingClientRect();
    if (!visible(candidate)) continue;
    var area = Math.max(0, rect.width) * Math.max(0, rect.height);
    var duration = isFinite(candidate.duration) ? candidate.duration : 0;
    var score = Math.min(area / 1000, 5000) + Math.min(duration, 36000) +
      (candidate.readyState > 0 ? 80 : 0) + (candidate.currentSrc ? 120 : 0) +
      (candidate.videoWidth > 0 && candidate.videoHeight > 0 ? 500 : 0) + (!candidate.paused ? 1000 : 0);
    if (duration > 0 && duration < 5) score -= 50000;
    if (score > best) { best = score; selected = j; }
  }
  var diag = function () {
    var lines = ['diag videos=' + videos.length + ' iframes=' + frames.length + ' openShadow=' + shadowCount +
      ' selected=' + (selected >= 0 ? 'v' + selected : 'none')];
    for (var k = 0; k < videos.length && k < 8; k++) {
      var item = videos[k], q = item.video, r = q.getBoundingClientRect();
      var d = isFinite(q.duration) ? Math.round(q.duration) : 'inf';
      var err = q.__jojoPlayError ? ' err=' + String(q.__jojoPlayError).slice(0, 28) : '';
      lines.push('v' + k + '@' + item.label + ' d=' + d + ' t=' + Math.round(q.currentTime || 0) +
        ' box=' + Math.round(r.width) + 'x' + Math.round(r.height) + ' media=' + q.videoWidth + 'x' + q.videoHeight +
        ' rs=' + q.readyState + ' ' + (q.paused ? 'paused' : 'playing') + err);
    }
    for (var f = 0; f < frames.length && f < 4; f++) {
      var frameHost = '';
      try { var u = new URL(frames[f].src, document.baseURI); frameHost = u.host + u.pathname.slice(0, 48); }
      catch (_) { frameHost = '(src vazio/relativo)'; }
      lines.push('frame' + f + '=' + frameHost + ' ' + Math.round(frames[f].rect.width) + 'x' + Math.round(frames[f].rect.height));
    }
    return lines.join(' | ');
  };
  if (cmd === 'diag') return diag();
  if (selected < 0) return 'none';
  var v = videos[selected].video;
  window.__jojoTransportVideo = v;
  return runOnVideo(v);
})(__CMD__, __ARG__);
"""


private const val FIND_PLAY_JS = """
(function () {
  var vw = window.innerWidth || 1, vh = window.innerHeight || 1;
  var center = function (el) {
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > vw || y > vh) return null;
    return Math.round(x) + ',' + Math.round(y) + ',' + vw + ',' + vh;
  };
  var sels = ['[class*="html5-vpl_play"]', '[class*="vid-card_play"]', '[class*="big-play"]', '[class*="bigPlay"]',
    '[class*="play-button"]', '[class*="playButton"]', '[class*="play_btn"]', '[class*="play-btn"]',
    'button[aria-label*="lay"]', '[role="button"][class*="play"]', 'button[class*="play"]', '[title*="lay"]'];
  for (var i = 0; i < sels.length; i++) {
    var els = document.querySelectorAll(sels[i]);
    for (var j = 0; j < els.length; j++) { var c = center(els[j]); if (c) return c; }
  }
  var v = document.querySelector('video');
  if (v) { var cv = center(v); if (cv) return cv; }
  var frames = document.querySelectorAll('iframe');
  var best = null, bestArea = -1;
  for (var k = 0; k < frames.length; k++) {
    var r = frames[k].getBoundingClientRect(), area = r.width * r.height;
    if (r.width >= 80 && r.height >= 45 && area > bestArea) { best = frames[k]; bestArea = area; }
  }
  if (best) { var cf = center(best); if (cf) return cf; }
  return '';
})()
"""

private suspend fun WebView.evalString(script: String): String = suspendCancellableCoroutine { cont ->
    evaluateJavascript(script) { raw -> if (cont.isActive) cont.resume(raw?.trim('"').orEmpty()) }
}

private fun transportScript(cmd: String, arg: Int = 0): String =
    TRANSPORT_JS.replace("__CMD__", "'" + cmd + "'").replace("__ARG__", arg.toString())

/** Navegação por foco para o player Bilibili em Android TV, sem cursor virtual. */
private const val BILIBILI_NAV_JS = """
(function (cmd) {
  var w = window;
  var S = w.__jojoBilibiliNav || (w.__jojoBilibiliNav = { active: null, styles: [], roots: null });

  function roots(refresh) {
    if (!refresh && S.roots) return S.roots;
    var out = [document], seen = [];
    while (out.length && seen.length < 40) {
      var root = out.shift();
      if (!root || seen.indexOf(root) >= 0) continue;
      seen.push(root);
      var nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.shadowRoot) out.push(el.shadowRoot);
        if (el.tagName === 'IFRAME') {
          try { if (el.contentDocument && el.contentDocument.documentElement) out.push(el.contentDocument); } catch (_) {}
        }
      }
    }
    S.roots = seen;
    return seen;
  }

  function cls(el) {
    var value = el && el.className;
    return typeof value === 'string' ? value : (value && value.baseVal) || '';
  }

  function seekTarget(el) {
    if (!el) return false;
    var c = cls(el);
    var label = ((el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || '');
    return (el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'range') ||
      (el.getAttribute && el.getAttribute('role') === 'slider') ||
      /(progress|seek|timebar|time-bar|playhead)/i.test(c + ' ' + label);
  }

  function visible(el) {
    if (!el || !el.isConnected || el.disabled || el.getAttribute('aria-hidden') === 'true') return false;
    var doc = el.ownerDocument || document, view = doc.defaultView || w, style;
    try { style = view.getComputedStyle(el); } catch (_) { return false; }
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width >= 8 && r.height >= 2 && r.right > 0 && r.bottom > 0 &&
      r.left < (view.innerWidth || 99999) && r.top < (view.innerHeight || 99999);
  }

  function installFocusStyle() {
    roots().forEach(function (root) {
      if (root.querySelector && root.querySelector('#jojo-bilibili-tv-focus-style')) return;
      var doc = root.nodeType === 9 ? root : root.ownerDocument;
      if (!doc || !doc.createElement) return;
      var style = doc.createElement('style');
      style.id = 'jojo-bilibili-tv-focus-style';
      style.textContent = '*:focus,*:focus-visible{outline:3px solid #ffe45c!important;outline-offset:2px!important;box-shadow:0 0 0 3px rgba(255,210,0,.45)!important}';
      try { (root.head || root).appendChild(style); S.styles.push(style); } catch (_) {}
    });
  }

  function focusables() {
    var selector = 'button,a[href],input:not([type="hidden"]),select,textarea,[role="button"],[role="menuitem"],[role="slider"],[tabindex],[aria-label],[title],[class*="ctrl-btn"],[class*="ctrl-play"],[class*="ctrl-pause"],[class*="control-btn"],[class*="progress"],[class*="quality"],[class*="volume"],[class*="fullscreen"],[class*="setting"],[class*="subtitle"],[class*="danmaku"]';
    var out = [], seen = [];
    roots().forEach(function (root) {
      if (!root.querySelectorAll) return;
      var nodes = root.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (seen.indexOf(el) >= 0 || !visible(el)) continue;
        var semantic = el.matches('button,a[href],input:not([type="hidden"]),select,textarea,[role="button"],[role="menuitem"],[role="slider"],[tabindex],[aria-label],[title]');
        var customControl = /(ctrl-btn|ctrl-play|ctrl-pause|control-btn|progress|seek|quality|volume|fullscreen|full-screen|setting|subtitle|danmaku)/i.test(cls(el));
        if (!semantic && !customControl) continue;
        if (el.tagName === 'BODY' || el.tagName === 'HTML' || el.tagName === 'VIDEO') continue;
        seen.push(el);
        out.push(el);
      }
    });
    return out;
  }

  function label(el) {
    if (!el) return '';
    var value = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || '';
    if (!value) value = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!value) value = cls(el).split(/\s+/).filter(Boolean).slice(-1)[0] || el.tagName.toLowerCase();
    return String(value).replace(/\s+/g, ' ').trim().slice(0, 36);
  }

  function focusItem(el) {
    if (!el) return 'none';
    try {
      if (el.tabIndex < 0) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true });
    } catch (_) { try { el.focus(); } catch (__) {} }
    S.active = el;
    return label(el);
  }

  function revealControls() {
    var videos = document.querySelectorAll('video'), chosen = null, area = -1;
    for (var i = 0; i < videos.length; i++) {
      var r = videos[i].getBoundingClientRect(), a = r.width * r.height;
      if (r.width > 80 && r.height > 45 && a > area) { chosen = videos[i]; area = a; }
    }
    var target = chosen || document.elementFromPoint((w.innerWidth || 1) / 2, (w.innerHeight || 1) - 24) || document.body;
    var rect = target && target.getBoundingClientRect ? target.getBoundingClientRect() : { left: 0, top: 0, width: w.innerWidth || 1, height: w.innerHeight || 1 };
    var x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height - 8);
    try {
      target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y, view: w }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y, view: w }));
    } catch (_) {}
  }

  function focused() {
    if (S.active && S.active.isConnected) return S.active;
    var active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
    return active && active !== document.body && active !== document.documentElement ? active : null;
  }

  function chooseInitial() {
    var list = focusables(), progress = list.filter(seekTarget);
    if (progress.length) {
      progress.sort(function (a, b) { return b.getBoundingClientRect().width - a.getBoundingClientRect().width; });
      return 'focus:' + focusItem(progress[0]);
    }
    return 'focus:' + focusItem(list[0]);
  }

  function move(delta) {
    var list = focusables();
    if (!list.length) return 'none';
    var active = focused();
    var current = active ? list.indexOf(active) : -1;
    var index = current < 0 ? (delta > 0 ? 0 : list.length - 1) : (current + delta + list.length) % list.length;
    return 'focus:' + focusItem(list[index]);
  }

  if (cmd === 'enter') {
    roots(true);
    installFocusStyle();
    S.enabled = true;
    revealControls();
    var first = chooseInitial();
    w.setTimeout(function () {
      if (S.enabled && (!S.active || !visible(S.active))) chooseInitial();
    }, 220);
    return first;
  }
  if (cmd === 'next') return move(1);
  if (cmd === 'prev') return move(-1);
  if (cmd === 'kind') {
    var current = focused();
    if (!current) return 'none';
    if (seekTarget(current)) return 'slider';
    return S.active && S.active.isConnected ? 'control' : 'native';
  }
  if (cmd === 'activate') {
    var active = focused();
    if (!active) return 'none';
    if (active.tagName === 'IFRAME') return 'native';
    if (seekTarget(active)) return 'slider';
    try { var name = label(active); active.click(); S.active = null; S.roots = null; return 'activated:' + name; } catch (_) { return 'none'; }
  }
  if (cmd === 'exit') {
    S.enabled = false;
    try { if (S.active && S.active.blur) S.active.blur(); } catch (_) {}
    S.active = null;
    S.styles.forEach(function (style) { try { if (style.parentNode) style.parentNode.removeChild(style); } catch (_) {} });
    S.styles = [];
    return 'exit';
  }
  return 'none';
})(__CMD__);
""";


/** Navegação universal por foco para controles de players web em Android TV. */
private const val WEB_PLAYER_NAV_JS = """
(function (cmd) {
  var w=window, S=w.__jojoUniversalNav||(w.__jojoUniversalNav={active:null,styles:[],roots:null});
  function roots(refresh){
    if(!refresh&&S.roots)return S.roots;
    var out=[document],seen=[];
    while(out.length&&seen.length<40){
      var root=out.shift(); if(!root||seen.indexOf(root)>=0)continue; seen.push(root);
      var nodes=root.querySelectorAll?root.querySelectorAll('*'):[];
      for(var i=0;i<nodes.length;i++){
        var el=nodes[i];
        if(el.shadowRoot)out.push(el.shadowRoot);
        if(el.tagName==='IFRAME'){try{if(el.contentDocument&&el.contentDocument.documentElement)out.push(el.contentDocument);}catch(_){}}
      }
    }
    S.roots=seen;
    return seen;
  }
  function cls(el){var v=el&&el.className;return typeof v==='string'?v:(v&&v.baseVal)||'';}
  function label(el){
    if(!el)return '';
    var t=(el.getAttribute&&(el.getAttribute('aria-label')||el.getAttribute('title')||el.getAttribute('data-action')))||'';
    if(!t)t=(el.innerText||el.textContent||'').replace(/\s+/g,' ').trim();
    if(!t)t=cls(el).split(/\s+/).filter(Boolean).slice(-1)[0]||el.tagName.toLowerCase();
    return String(t).replace(/\s+/g,' ').trim().slice(0,48);
  }
  function visible(el){
    if(!el||!el.isConnected||el.disabled||el.getAttribute('aria-hidden')==='true')return false;
    var d=el.ownerDocument||document,v=d.defaultView||w,s;
    try{s=v.getComputedStyle(el);}catch(_){return false;}
    if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity||1)===0)return false;
    var r=el.getBoundingClientRect();
    return r.width>=8&&r.height>=6&&r.right>0&&r.bottom>0&&r.left<(v.innerWidth||99999)&&r.top<(v.innerHeight||99999);
  }
  function slider(el){return (el.tagName==='INPUT'&&String(el.type).toLowerCase()==='range')||(el.getAttribute&&el.getAttribute('role')==='slider')||/(progress|seek|timebar|scrubber)/i.test(cls(el)+' '+label(el));}
  function playerRects(){
    var map=[];
    roots().forEach(function(root){
      if(!root.querySelectorAll)return;
      var d=root.nodeType===9?root:root.ownerDocument; if(!d)return;
      var ns=root.querySelectorAll('video,iframe');
      for(var i=0;i<ns.length;i++){
        var r=ns[i].getBoundingClientRect(); if(r.width<160||r.height<90)continue;
        var a=r.width*r.height,m=null;
        for(var k=0;k<map.length;k++)if(map[k].d===d){m=map[k];break;}
        if(!m)map.push({d:d,r:r,a:a}); else if(a>m.a){m.r=r;m.a=a;}
      }
    });
    return map;
  }
  function insidePlayer(e,map){
    var d=e.ownerDocument||document,rr=null;
    for(var k=0;k<map.length;k++)if(map[k].d===d){rr=map[k].r;break;}
    if(!rr)return true;
    var r=e.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,pad=12;
    return cx>=rr.left-pad&&cx<=rr.right+pad&&cy>=rr.top-pad&&cy<=rr.bottom+pad;
  }
  function leavesPage(e){
    if(!e||e.tagName!=='A')return false;
    var h=(e.getAttribute('href')||'').trim();
    return !!h&&h.charAt(0)!=='#'&&!/^javascript:/i.test(h);
  }
  function controls(forceRoots){
    if(forceRoots)roots(true);
    var pmap=playerRects();
    var sel='button,a[href],input:not([type="hidden"]),select,textarea,[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="slider"],[tabindex],[aria-label],[title],[class*="play"],[class*="pause"],[class*="control"],[class*="quality"],[class*="resolution"],[class*="volume"],[class*="fullscreen"],[class*="setting"],[class*="subtitle"],[class*="progress"],[class*="seek"],[class*="scrubber"],[class*="speed"],[class*="close"],[class*="menu"],[class*="item"],[class*="btn"],[class*="option"],div,span';
    var out=[],seen=[];
    roots().forEach(function(root){
      if(!root.querySelectorAll)return;
      var nodes=root.querySelectorAll(sel);
      for(var i=0;i<nodes.length;i++){
        var e=nodes[i],t=label(e),c=cls(e)+' '+t;
        if(seen.indexOf(e)>=0||!visible(e)||/^(BODY|HTML|VIDEO|IFRAME|SCRIPT|STYLE|OPTION)$/.test(e.tagName)||t.length>64)continue;
        if(leavesPage(e)||!insidePlayer(e,pmap))continue;
        var semantic=e.matches('button,a[href],input:not([type="hidden"]),select,textarea,[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="slider"],[tabindex],[aria-label],[title]');
        var custom=/(play|pause|control|quality|resolution|volume|fullscreen|setting|subtitle|audio|progress|seek|scrubber|speed|menu|close|exit)/i.test(c);
        var pointerLike = (e.tagName === 'DIV' || e.tagName === 'SPAN') && t.length > 0 &&
          (e.ownerDocument.defaultView || w).getComputedStyle(e).cursor === 'pointer';
        if(!semantic&&!custom&&!pointerLike)continue;
        var r=e.getBoundingClientRect();if(r.width>(w.innerWidth||99999)*.92||r.height>(w.innerHeight||99999)*.45)continue;
        seen.push(e);out.push(e);
      }
    });
    return out.filter(function(e){return !out.some(function(ch){return ch!==e&&e.contains(ch);});}).sort(function(a,b){
      var x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return Math.abs(x.top-y.top)>4?x.top-y.top:x.left-y.left;
    });
  }
  function styleFocus(){
    roots().forEach(function(root){
      if(root.querySelector&&root.querySelector('#jojo-tv-universal-focus'))return;
      var d=root.nodeType===9?root:root.ownerDocument;if(!d||!d.createElement)return;
      var st=d.createElement('style');st.id='jojo-tv-universal-focus';
      st.textContent='*:focus,*:focus-visible{outline:3px solid #ffe45c!important;outline-offset:3px!important;box-shadow:0 0 0 3px rgba(255,210,0,.42)!important;border-radius:4px!important}';
      try{(root.head||root).appendChild(st);S.styles.push(st);}catch(_){}
    });
  }
  function reveal(){
    var target=null,area=-1;
    roots().forEach(function(root){if(!root.querySelectorAll)return;var ns=root.querySelectorAll('video,iframe');for(var i=0;i<ns.length;i++){var r=ns[i].getBoundingClientRect(),a=r.width*r.height;if(r.width>80&&r.height>45&&a>area){target=ns[i];area=a;}}});
    if(target){var d=target.ownerDocument||document,v=d.defaultView||w,r=target.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height-12;try{target.dispatchEvent(new v.MouseEvent('mousemove',{bubbles:true,clientX:x,clientY:y,view:v}));d.dispatchEvent(new v.MouseEvent('mousemove',{bubbles:true,clientX:x,clientY:y,view:v}));}catch(_){}}
  }
  function activeIndex(list){
    if(S.active&&list.indexOf(S.active)>=0)return list.indexOf(S.active);
    for(var i=0;i<list.length;i++){var e=list[i],st=(e.getAttribute('aria-selected')||'')+' '+(e.getAttribute('aria-checked')||'')+' '+(e.getAttribute('aria-current')||'')+' '+cls(e);if(/selected|checked|current|focused|active/i.test(st))return i;}
    return list.findIndex(function(e){return e===(e.ownerDocument||document).activeElement;});
  }
  function focus(e){if(!e)return 'none';try{if(e.tabIndex<0)e.setAttribute('tabindex','-1');e.focus({preventScroll:true});}catch(_){try{e.focus();}catch(__){}}S.active=e;return 'focus:'+label(e);}
  function move(dir){
    var list=controls();
    if(!list.length || (S.active && !S.active.isConnected)) list=controls(true);
    if(!list.length)return 'none';var ix=activeIndex(list);
    if(ix<0){var p=list.findIndex(function(e){return /(play|reproduzir|assistir|iniciar)/i.test(label(e));});return focus(list[p>=0?p:0]);}
    var a=list[ix].getBoundingClientRect(),ax=a.left+a.width/2,ay=a.top+a.height/2,dx=dir==='left'?-1:dir==='right'?1:0,dy=dir==='up'?-1:dir==='down'?1:0,best=-1,score=Infinity;
    for(var i=0;i<list.length;i++){if(i===ix)continue;var r=list[i].getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,primary=dx?(x-ax)*dx:(y-ay)*dy;if(primary<=2)continue;var cross=dx?Math.abs(y-ay):Math.abs(x-ax),s=primary+cross*1.65;if(s<score){score=s;best=i;}}
    if(best<0)best=(ix+((dir==='left'||dir==='up')?-1:1)+list.length)%list.length;return focus(list[best]);
  }
  if(cmd==='enter'){roots(true);styleFocus();S.enabled=true;reveal();var l=controls();if(!l.length)return 'none';var p=l.findIndex(function(e){return /(play|reproduzir|assistir|iniciar)/i.test(label(e));});return focus(l[p>=0?p:0]);}
  if(cmd==='up'||cmd==='down'||cmd==='left'||cmd==='right')return move(cmd);
  if(cmd==='kind'){var l=controls(),i=activeIndex(l),e=i>=0?l[i]:null;return !e?'none':slider(e)?'slider':'control';}
  if(cmd==='activate'){var l=controls(),i=activeIndex(l),e=i>=0?l[i]:null;if(!e)return 'none';if(slider(e))return 'slider';if(leavesPage(e))return 'none';try{var name=label(e);e.click();S.active=null;S.roots=null;return 'activated:'+name;}catch(_){return 'none';}}
  if(cmd==='exit'){S.enabled=false;try{if(S.active&&S.active.blur)S.active.blur();}catch(_){}S.active=null;S.styles.forEach(function(st){try{if(st.parentNode)st.parentNode.removeChild(st);}catch(_){}});S.styles=[];S.roots=null;return 'exit';}
  return 'none';
})(__CMD__);
""";

private fun webPlayerNavScript(command: String): String =
    WEB_PLAYER_NAV_JS.replace("__CMD__", "'" + command + "'")


/** Teclas do controle remoto no menu de qualidade OK.ru. */
private const val OKRU_QUALITY_NAV_JS = """
(function (command) {
  var w = window;
  var S = w.__jojoOkRuQualityNav || (w.__jojoOkRuQualityNav = {
    active: null, inOther: false, roots: null, optionCache: null, optionCacheMode: null
  });
  if (typeof S.inOther !== 'boolean') S.inOther = false;
  // Presets in the first screen + real resolution labels in the "Other" submenu.
  // Numeric heights are intentionally open-ended; not every video offers every height.
  var presetPattern = /^(?:auto(?:\s*[·•-]\s*\d{3,4}\s*p)?|data\s*(?:saving|saver)|high(?:er)?\s*(?:picture\s*)?quality|other|more|advanced|авто|эконом\w*|высок\w*\s+качеств\w*|друг\w*|дополнительно)\b/i;
  var backPattern = /^(?:back|voltar|назад)\b/i;
  var renditionPattern = /(?:\b\d{3,4}\s*[pi]\b|\b\d{3,4}\s*[x×]\s*\d{3,4}\b|\b[248]\s*k\b|\buhd\b|\b(?:ultra|quad|full|hd|sd|low|lowest|mobile)\b)/i;

  function roots(refresh) {
    if (!refresh && S.roots) return S.roots;
    var out = [document], seen = [];
    while (out.length && seen.length < 40) {
      var root = out.shift();
      if (!root || seen.indexOf(root) >= 0) continue;
      seen.push(root);
      var nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.shadowRoot) out.push(el.shadowRoot);
        if (el.tagName === 'IFRAME') {
          try { if (el.contentDocument && el.contentDocument.documentElement) out.push(el.contentDocument); } catch (_) {}
        }
      }
    }
    S.roots = seen;
    return seen;
  }

  function label(el) {
    if (!el) return '';
    var value = (el.getAttribute && (
      el.getAttribute('aria-label') || el.getAttribute('title') ||
      el.getAttribute('data-value') || el.getAttribute('data-quality') ||
      el.getAttribute('data-res')
    )) || '';
    if (!value) {
      var raw = el.innerText || el.textContent || '';
      // Ignore the explanatory sentence under labels such as "Data saving".
      var lines = String(raw).split(/\n+/).map(function (line) {
        return line.replace(/^[✓✔︎✔●•›»\s]+/, '').replace(/\s+/g, ' ').trim();
      }).filter(Boolean);
      value = lines[0] || raw;
    }
    value = String(value).replace(/^[✓✔︎✔●•›»\s]+/, '').replace(/\s+/g, ' ').trim();
    // Some player builds put the title and its explanation on a single line.
    var preset = value.match(/^(?:auto(?:\s*[·•-]\s*\d{3,4}\s*p)?|data\s*(?:saving|saver)|high(?:er)?\s*(?:picture\s*)?quality|other|more|advanced|авто|эконом\w*|высок\w*\s+качеств\w*|друг\w*|дополнительно)/i);
    if (preset) return preset[0];
    var back = value.match(/^(?:back|voltar|назад)\b/i);
    if (back) return back[0];
    var rendition = value.match(/(?:\b\d{3,4}\s*[pi]\b|\b\d{3,4}\s*[x×]\s*\d{3,4}\b|\b[248]\s*k\b|\buhd\b|\b(?:ultra|quad|full|hd|sd|low|lowest|mobile)\b)/i);
    return rendition ? rendition[0] : value;
  }

  function visible(el) {
    if (!el || !el.isConnected || el.disabled || el.getAttribute('aria-hidden') === 'true') return false;
    var doc = el.ownerDocument || document, view = doc.defaultView || w, style;
    try { style = view.getComputedStyle(el); } catch (_) { return false; }
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) === 0) return false;
    var rect = el.getBoundingClientRect();
    return rect.width >= 18 && rect.height >= 10 && rect.right > 0 && rect.bottom > 0 &&
      rect.left < (view.innerWidth || 99999) && rect.top < (view.innerHeight || 99999);
  }

  function interactive(el) {
    if (!el) return false;
    if (el.matches('button,a[href],[role="menuitem"],[role="option"],[role="radio"],[tabindex],li')) return true;
    try { return (el.ownerDocument.defaultView || w).getComputedStyle(el).cursor === 'pointer'; }
    catch (_) { return false; }
  }

  function options(submenuMode, forceRefresh) {
    var inSubmenu = typeof submenuMode === 'boolean' ? submenuMode : S.inOther;
    if (!forceRefresh && S.optionCache && S.optionCacheMode === inSubmenu &&
        S.optionCache.length && S.optionCache.every(function (el) { return el.isConnected && visible(el); })) {
      return S.optionCache;
    }
    var out = [];
    roots().forEach(function (root) {
      if (!root.querySelectorAll) return;
      var nodes = root.querySelectorAll(
        'button,a[href],[role="menuitem"],[role="option"],[role="radio"],[tabindex],li,' +
        '[class*="quality"],[class*="resolution"],[class*="option"],[class*="item"],div,span'
      );
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i], text = label(el);
        var isPreset = presetPattern.test(text);
        var isBack = backPattern.test(text);
        var isRendition = renditionPattern.test(text);
        var recognized = isPreset || isRendition || (inSubmenu && isBack);
        // Once "Other" is opened, ignore the parent presets and navigate the rendition list.
        if (inSubmenu ? (isPreset || (!isRendition && !isBack)) : (!isPreset || isBack)) continue;
        if (!recognized || !visible(el) || !interactive(el) || text.length > 54) continue;
        var rect = el.getBoundingClientRect();
        if (rect.height > 88 || rect.width > (w.innerWidth || 99999) * 0.9) continue;
        var duplicate = out.some(function (old) {
          var oldRect = old.getBoundingClientRect();
          return label(old) === text &&
            Math.abs(oldRect.top - rect.top) < 2 &&
            Math.abs(oldRect.left - rect.left) < 2 &&
            Math.abs(oldRect.width - rect.width) < 4 &&
            Math.abs(oldRect.height - rect.height) < 4;
        });
        if (!duplicate) out.push(el);
      }
    });
    // Evita escolher o contêiner inteiro quando ele contém opções menores individuais.
    out = out.filter(function (el) {
      return !out.some(function (child) {
        return child !== el && el.contains(child) &&
          (presetPattern.test(label(child)) || renditionPattern.test(label(child)) || (inSubmenu && backPattern.test(label(child))));
      });
    });
    out.sort(function (a, b) {
      var ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      return Math.abs(ar.top - br.top) > 3 ? ar.top - br.top : ar.left - br.left;
    });
    S.optionCache = out.length ? out : null;
    S.optionCacheMode = inSubmenu;
    return out;
  }

  function selectedIndex(list) {
    if (S.active && list.indexOf(S.active) >= 0) return list.indexOf(S.active);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var state = (el.getAttribute('aria-selected') || '') + ' ' +
        (el.getAttribute('aria-checked') || '') + ' ' +
        (el.getAttribute('aria-current') || '') + ' ' + (el.className || '');
      if (/true|active|selected|checked|current|focused/i.test(String(state))) return i;
    }
    var active = list.findIndex(function (el) {
      return el === (el.ownerDocument || document).activeElement;
    });
    return active;
  }

  function reveal(el) {
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' }); }
    catch (_) { try { el.scrollIntoView(false); } catch (__) {} }
    var parent = el.parentElement;
    while (parent && parent !== el.ownerDocument.documentElement) {
      var view = parent.ownerDocument.defaultView || w, style;
      try { style = view.getComputedStyle(parent); } catch (_) { style = null; }
      if (style && /(auto|scroll|overlay)/.test(style.overflowY + ' ' + style.overflow)) {
        var item = el.getBoundingClientRect(), box = parent.getBoundingClientRect();
        if (item.top < box.top) parent.scrollTop -= box.top - item.top;
        else if (item.bottom > box.bottom) parent.scrollTop += item.bottom - box.bottom;
      }
      parent = parent.parentElement;
    }
  }

  function currentOptions() {
    var list = options(S.inOther);
    // Other may animate/load asynchronously. Do not leave submenu mode just because
    // its resolutions have not appeared yet; reset only when the preset menu is visible again.
    if (!list.length && S.inOther) {
      var presets = options(false, true);
      if (presets.length >= 2) {
        S.inOther = false;
        S.active = null;
        list = presets;
      }
    }
    return list.length >= (S.inOther ? 1 : 2) ? list : [];
  }

  if (command === 'up' || command === 'down') {
    var list = currentOptions();
    if (!list.length) return 'none';
    var current = selectedIndex(list);
    var next = current < 0
      ? (command === 'down' ? 0 : list.length - 1)
      : Math.max(0, Math.min(list.length - 1, current + (command === 'down' ? 1 : -1)));
    var target = list[next];
    try {
      if (target.tabIndex < 0) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    } catch (_) { try { target.focus(); } catch (__) {} }
    S.active = target;
    reveal(target);
    return 'moved:' + label(target).slice(0, 42);
  }

  if (command === 'activate') {
    var list = currentOptions();
    if (!list.length) return 'none';
    var index = selectedIndex(list);
    if (index < 0) index = 0;
    var target = list[index];
    try {
      if (target.tabIndex < 0) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      reveal(target);
      var chosenLabel = label(target);
      target.click();
      S.active = null;
      S.roots = null;
      S.optionCache = null;
      if (/^(?:other|more|advanced|друг\w*|дополнительно)\b/i.test(chosenLabel)) {
        S.inOther = true;
        return 'more:' + chosenLabel.slice(0, 42);
      }
      if (backPattern.test(chosenLabel)) {
        S.inOther = false;
        return 'back:' + chosenLabel.slice(0, 42);
      }
      S.inOther = false;
      return 'activated:' + chosenLabel.slice(0, 42);
    } catch (_) { return 'none'; }
  }
  return 'none';
})(__CMD__);
""";

private fun okRuQualityNavScript(command: String): String =
    OKRU_QUALITY_NAV_JS.replace("__CMD__", "'" + command + "'")

private fun bilibiliNavScript(command: String): String =
    BILIBILI_NAV_JS.replace("__CMD__", "'" + command + "'")

private fun formatBitrate(bps: Long): String =
    if (bps <= 0L) "—" else "%.1f Mbps".format(java.util.Locale.ROOT, bps / 1_000_000.0)

/** Fator visual do ponteiro compacto do OK.ru; não altera a coordenada usada para clicar. */
private const val OKRU_CURSOR_SCALE = 0.40f

/** Estado mostrado na barra de controle própria (posição/duração em segundos). */
private data class TransportInfo(val position: Int, val duration: Int, val paused: Boolean, val label: String)

private fun formatClock(totalSeconds: Int): String {
    val seconds = totalSeconds.coerceAtLeast(0)
    val h = seconds / 3600
    val m = (seconds % 3600) / 60
    val s = seconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

/** Toque de verdade (com cara de dedo) numa posição da WebView: aceito como gesto do usuário pelos players. */
private fun tapWebView(web: WebView, x: Float, y: Float) {
    val downTime = SystemClock.uptimeMillis()
    val down = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, x, y, 0)
    val up = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, x, y, 0)
    try {
        web.dispatchTouchEvent(down)
        web.dispatchTouchEvent(up)
    } finally {
        down.recycle()
        up.recycle()
    }
}

/** Teclas de transporte: setas/OK no OK.ru e Bilibili; teclas de mídia em qualquer player web. */
private fun transportKeyFor(keyCode: Int, okRu: Boolean, bilibili: Boolean = false): Pair<String, Int>? = when (keyCode) {
    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "toggle" to 0
    KeyEvent.KEYCODE_MEDIA_PLAY -> "play" to 0
    KeyEvent.KEYCODE_MEDIA_PAUSE -> "pause" to 0
    KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD -> "seek" to -15
    KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_STEP_FORWARD -> "seek" to 15
    // CH+/CH− (ou PgUp/PgDn): pulo de 5 minutos, útil em shows de horas.
    KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP -> "seek" to 300
    KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN -> "seek" to -300
    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> if (okRu || bilibili) "toggle" to 0 else null
    KeyEvent.KEYCODE_DPAD_LEFT -> if (okRu || bilibili) "seek" to -10 else null
    KeyEvent.KEYCODE_DPAD_RIGHT -> if (okRu || bilibili) "seek" to 10 else null
    else -> null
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
    onDiagnosticStatus: (String) -> Unit = {},
    jojoPlayerEnabled: Boolean = false,
    onFinished: () -> Unit = {},
) {
    val context = LocalContext.current
    val appContext = remember(context) { context.applicationContext }
    val mediaHttpClient = remember(appContext) {
        OkHttpClient.Builder()
            .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }
    val activity = context as? Activity
    val activityManager = remember(appContext) {
        appContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
    }
    val memoryClassMb = activityManager?.memoryClass ?: 128
    val isProtectedPpvPlayback = remember(grant.sessionToken) {
        grant.sessionToken.matches(Regex("^[A-Za-z0-9_-]{43}$"))
    }
    val displayMetrics = remember(context) { context.resources.displayMetrics }
    val maxDisplayWidth = maxOf(displayMetrics.widthPixels, displayMetrics.heightPixels).coerceIn(854, 3840)
    val maxDisplayHeight = minOf(displayMetrics.widthPixels, displayMetrics.heightPixels).coerceIn(480, 2160)
    val initialAdaptiveMaxHeight = remember(grant.url, memoryClassMb, maxDisplayHeight, isProtectedPpvPlayback) {
        if (!isProtectedPpvPlayback) maxDisplayHeight else when {
            memoryClassMb <= 128 -> minOf(maxDisplayHeight, 480)
            memoryClassMb <= 256 -> minOf(maxDisplayHeight, 720)
            else -> minOf(maxDisplayHeight, 1080)
        }
    }
    var adaptiveVideoMaxHeight by remember(grant.url) { mutableStateOf(initialAdaptiveMaxHeight) }
    val wasWindowFullscreen = remember(activity) {
        activity?.window?.attributes?.flags?.and(WindowManager.LayoutParams.FLAG_FULLSCREEN) != 0
    }
    val host = remember(grant.url) { runCatching { java.net.URI(grant.url).host?.lowercase().orEmpty() }.getOrDefault("") }
    val isBilibili = host == "bilibili.tv" || host.endsWith(".bilibili.tv")
    val isOkRu = host == "ok.ru" || host.endsWith(".ok.ru")
    var okRuResolvedUrl by remember(grant.url) { mutableStateOf("") }
    var okRuResolvedType by remember(grant.url) { mutableStateOf("mp4") }
    var okRuResolvedQuality by remember(grant.url) { mutableStateOf("") }
    var okRuQualityCap by remember(grant.url) { mutableStateOf(OkRuStreamResolver.AUTO) }
    var okRuHlsFailed by remember(grant.url) { mutableStateOf(false) }
    var resumePositionMs by remember(grant.url) { mutableStateOf(grant.startPositionMillis) }
    var showQualityDialog by remember(grant.url) { mutableStateOf(false) }
    val qualityFirstFocusRequester = remember { FocusRequester() }
    LaunchedEffect(showQualityDialog) {
        if (showQualityDialog) {
            // O Dialog do Compose é criado em outra janela; espera o primeiro botão
            // entrar na árvore de foco antes de pedir foco (Android TV/controle remoto).
            delay(180L)
            runCatching { qualityFirstFocusRequester.requestFocus() }
        }
    }
    var okRuResolving by remember(grant.url) { mutableStateOf(grant.type == "iframe" && isOkRu) }
    var okRuResolveError by remember(grant.url) { mutableStateOf("") }
    val okRuNativePlayback = grant.type == "iframe" && isOkRu && okRuResolvedUrl.isNotBlank()
    val effectivePlaybackType = if (okRuNativePlayback) okRuResolvedType else grant.type
    val effectivePlaybackUrl = if (okRuNativePlayback) okRuResolvedUrl else grant.url
    var pageLoading by remember(grant.url) { mutableStateOf(grant.type == "iframe") }
    var webError by remember(grant.url) { mutableStateOf("") }
    var webRendererGone by remember(grant.url) { mutableStateOf(false) }
    var nativeError by remember(grant.url) { mutableStateOf("") }
    var nativeBuffering by remember(grant.url) { mutableStateOf(true) }
    var nativeDecoder by remember(grant.url) { mutableStateOf("aguardando decoder") }
    var nativeResolution by remember(grant.url) { mutableStateOf("—") }
    var nativeDroppedFrames by remember(grant.url) { mutableStateOf(0) }
    var nativeBandwidthBps by remember(grant.url) { mutableStateOf(0L) }
    var nativeBufferingCount by remember(grant.url) { mutableStateOf(0) }
    var nativeBufferingTotalMs by remember(grant.url) { mutableStateOf(0L) }
    var nativeLastLoadError by remember(grant.url) { mutableStateOf("") }
    var availableMemoryMb by remember(grant.url) { mutableStateOf(-1L) }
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
    // Player JOJO desligado por padrão; azul ou botão na tela ativa os controles extras.
    var jojoControlsEnabled by remember(grant.sessionToken) { mutableStateOf(jojoPlayerEnabled) }
    // Só controla a aparência. NÃO é chave de nenhum remember do player: alternar não recria ExoPlayer nem WebView.
    var overlaysVisible by remember(grant.sessionToken) { mutableStateOf(false) }
    val playerModeFocusRequester = remember { FocusRequester() }
    LaunchedEffect(grant.sessionToken) {
        if (!jojoControlsEnabled) {
            delay(1200)
            runCatching { playerModeFocusRequester.requestFocus() }
        }
    }
    val overlaysVisibleNow = rememberUpdatedState(overlaysVisible)
    val diagnosticStatusNow = rememberUpdatedState(onDiagnosticStatus)
    LaunchedEffect(overlaysVisible, appContext) {
        if (!overlaysVisible) return@LaunchedEffect
        val manager = appContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            ?: return@LaunchedEffect
        val memory = ActivityManager.MemoryInfo()
        while (true) {
            manager.getMemoryInfo(memory)
            availableMemoryMb = memory.availMem / (1024L * 1024L)
            delay(3000L)
        }
    }
    val finishCallbackNow = rememberUpdatedState(onFinished)
    val jojoPlayerEnabledNow = rememberUpdatedState(jojoControlsEnabled)
    var finishNotified by remember(grant.sessionToken, grant.url) { mutableStateOf(false) }
    var nativePosition by remember(grant.sessionToken, grant.url) { mutableStateOf(0L) }
    var nativeDuration by remember(grant.sessionToken, grant.url) { mutableStateOf(0L) }
    var nativeIsPlaying by remember(grant.sessionToken, grant.url) { mutableStateOf(false) }
    var nativeBuffered by remember(grant.sessionToken, grant.url) { mutableStateOf(0L) }
    var nativeBarVisible by remember(grant.sessionToken, grant.url) { mutableStateOf(true) }
    var nativeKick by remember(grant.sessionToken, grant.url) { mutableStateOf(1) }
    var nativeLabel by remember(grant.sessionToken, grant.url) { mutableStateOf("") }
    var nativeSpeed by remember(grant.sessionToken, grant.url) { mutableStateOf(1f) }
    val nativePlayerHolder = remember { arrayOfNulls<ExoPlayer>(1) }
    val seekScope = rememberCoroutineScope()
    var seekPreview by remember(grant.sessionToken, grant.url) { mutableStateOf<Long?>(null) }
    val seekJob = remember { arrayOfNulls<Job>(1) }
    val lastSeekStep = remember { longArrayOf(0L) }
    LaunchedEffect(nativeKick) {
        nativeBarVisible = true
        delay(4000)
        nativeBarVisible = false
        nativeLabel = ""
    }
    var hintVisible by remember(grant.sessionToken) { mutableStateOf(true) }
    var firstRun by remember(grant.sessionToken) { mutableStateOf(true) }
    var pointerMode by remember(grant.sessionToken) { mutableStateOf(false) }
    var webNavMode by remember(grant.sessionToken) { mutableStateOf(false) }
    var bilibiliNavMode by remember(grant.sessionToken) { mutableStateOf(false) }
    var okRuNavMode by remember(grant.sessionToken) { mutableStateOf(false) }
    var autoplayNeedsClick by remember(grant.sessionToken) { mutableStateOf(false) }
    // Test modes: 0 = JS, 1 = OK vira toque, 2 = User-Agent móvel, 3 = teclas passam à WebView.
    var transportMode by remember(grant.sessionToken) { mutableStateOf(0) }
    var transportToast by remember(grant.sessionToken) { mutableStateOf(0 to "") }
    var transportInfo by remember(grant.sessionToken) { mutableStateOf<TransportInfo?>(null) }
    var transportBarVisible by remember(grant.sessionToken) { mutableStateOf(false) }
    var transportKick by remember(grant.sessionToken) { mutableStateOf(0) }

    LaunchedEffect(grant.url, isOkRu, okRuQualityCap, okRuHlsFailed) {
        if (grant.type != "iframe" || !isOkRu) return@LaunchedEffect
        okRuResolving = true
        okRuResolveError = ""
        try {
            okRuResolvedUrl = ""
            val resolved = OkRuStreamResolver.resolve(grant.url, okRuQualityCap, allowHls = !okRuHlsFailed)
            okRuResolvedUrl = resolved.url
            okRuResolvedType = resolved.type
            okRuResolvedQuality = resolved.quality
            transportToast = (transportToast.first + 1) to "OK.RU NATIVO · " + resolved.quality
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (error: Exception) {
            okRuResolveError = error.message ?: "Não foi possível resolver o vídeo do OK.ru."
            transportToast = (transportToast.first + 1) to "OK.ru: " + okRuResolveError.take(100) + " · usando embed"
        } finally {
            okRuResolving = false
        }
    }

    // Lê posição/estado do vídeo da página e atualiza a barra própria. kick = true reinicia o tempo de exibição.
    fun refreshTransportBar(web: WebView, kick: Boolean) {
        web.evaluateJavascript(transportScript("info")) { raw ->
            val parts = raw?.trim('"').orEmpty().split(':')
            if (parts.size == 5 && parts[0] == "info") {
                val paused = parts[3] == "1"
                val ready = parts[4].toIntOrNull() ?: 0
                val label = when {
                    paused -> "⏸ Pausado"
                    ready < 3 -> "◌ Carregando"
                    else -> "▶ Reproduzindo"
                }
                transportInfo = TransportInfo(parts[1].toIntOrNull() ?: 0, parts[2].toIntOrNull() ?: 0, paused, label)
                if (kick) transportKick += 1
            } else if (raw?.trim('"') == "none") {
                transportInfo = null
            }
        }
    }
    // Avança/volta o vídeo da página e mostra a barra (usado no modo azul quando nenhum botão está em foco).
    fun seekWithBar(web: WebView, direction: Int, repeatCount: Int) {
        val step = 10 * (1 + (repeatCount / 4).coerceAtMost(5)) * direction
        web.evaluateJavascript(transportScript("seek", step)) { raw ->
            if (raw?.trim('"').orEmpty().startsWith("seek-requested:")) refreshTransportBar(web, kick = true)
        }
    }
    val webHolder = remember { arrayOfNulls<WebView>(1) }
    val webRootHolder = remember { arrayOfNulls<FrameLayout>(1) }
    val pointerViewHolder = remember { arrayOfNulls<View>(1) }
    var pointerX by remember(grant.sessionToken) { mutableStateOf(0f) }
    var pointerY by remember(grant.sessionToken) { mutableStateOf(0f) }
    val pointerDensity = remember(context) { context.resources.displayMetrics.density }
    fun setPointerMode(enabled: Boolean) {
        pointerMode = enabled
        hintVisible = true
        val cursor = pointerViewHolder[0]
        val root = webRootHolder[0]
        if (enabled && cursor != null && root != null && root.width > 0 && root.height > 0) {
            pointerX = root.width / 2f
            pointerY = root.height / 2f
            cursor.translationX = pointerX - (8f * OKRU_CURSOR_SCALE) * pointerDensity
            cursor.translationY = pointerY - (5f * OKRU_CURSOR_SCALE) * pointerDensity
            cursor.visibility = View.VISIBLE
            cursor.elevation = 100f * pointerDensity
            cursor.bringToFront()
        } else {
            cursor?.visibility = View.GONE
        }
    }
    fun moveVirtualPointer(keyCode: Int, repeatCount: Int) {
        val root = webRootHolder[0] ?: return
        val cursor = pointerViewHolder[0] ?: return
        val step = (root.width.coerceAtLeast(root.height) * 0.035f).coerceIn(24f, 72f)
        val multiplier = if (repeatCount > 0) 1.35f else 1f
        when (keyCode) {
            KeyEvent.KEYCODE_DPAD_UP -> pointerY -= step * multiplier
            KeyEvent.KEYCODE_DPAD_DOWN -> pointerY += step * multiplier
            KeyEvent.KEYCODE_DPAD_LEFT -> pointerX -= step * multiplier
            KeyEvent.KEYCODE_DPAD_RIGHT -> pointerX += step * multiplier
        }
        pointerX = pointerX.coerceIn(4f, (root.width - 4).coerceAtLeast(4).toFloat())
        pointerY = pointerY.coerceIn(4f, (root.height - 4).coerceAtLeast(4).toFloat())
        cursor.translationX = pointerX - (8f * OKRU_CURSOR_SCALE) * pointerDensity
        cursor.translationY = pointerY - (5f * OKRU_CURSOR_SCALE) * pointerDensity
        cursor.bringToFront()
    }
    fun dispatchBilibiliTab(web: WebView, backwards: Boolean) {
        val now = SystemClock.uptimeMillis()
        val meta = if (backwards) KeyEvent.META_SHIFT_ON else 0
        web.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_TAB, 0, meta))
        web.dispatchKeyEvent(KeyEvent(now, now + 1, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_TAB, 0, meta))
    }
    fun dispatchBilibiliKey(web: WebView, keyCode: Int) {
        val now = SystemClock.uptimeMillis()
        web.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
        web.dispatchKeyEvent(KeyEvent(now, now + 1, KeyEvent.ACTION_UP, keyCode, 0))
    }
    fun setBilibiliNavMode(enabled: Boolean) {
        bilibiliNavMode = enabled
        hintVisible = true
        val web = webHolder[0] ?: return
        if (enabled) {
            web.postDelayed({
                if (bilibiliNavMode) {
                    web.evaluateJavascript(bilibiliNavScript("enter")) { raw ->
                        if (raw?.trim('"') == "focus:none") {
                            web.requestFocus()
                            dispatchBilibiliTab(web, backwards = false)
                            transportToast = (transportToast.first + 1) to "Navegação nativa do Bilibili ativada"
                        }
                    }
                }
            }, 160)
        } else {
            web.evaluateJavascript(bilibiliNavScript("exit"), null)
            web.requestFocus()
        }
    }
    /**
     * O OK.ru já recebe setas e OK como teclas do próprio WebView.
     * O modo apenas deixa de interceptá-las para seek/play-pause e entrega o D-pad
     * ao Chromium, que move o foco entre os controles HTML e ativa o item focado.
     */
    fun setOkRuNavMode(enabled: Boolean) {
        okRuNavMode = enabled
        hintVisible = true
        setPointerMode(false)
        val web = webHolder[0] ?: return
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        web.post {
            if (okRuNavMode == enabled) web.requestFocus()
        }
    }

    fun dispatchWebPlayerKey(web: WebView, keyCode: Int) {
        val now = SystemClock.uptimeMillis()
        web.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
        web.dispatchKeyEvent(KeyEvent(now, now + 1, KeyEvent.ACTION_UP, keyCode, 0))
    }
    fun setWebNavMode(enabled: Boolean) {
        webNavMode = enabled
        setPointerMode(false)
        if (okRuNavMode) setOkRuNavMode(false)
        if (bilibiliNavMode) setBilibiliNavMode(false)
        hintVisible = true
        val web = webHolder[0] ?: return
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        web.requestFocus()
        web.evaluateJavascript(webPlayerNavScript(if (enabled) "enter" else "exit")) { raw ->
            val result = raw?.trim('"').orEmpty()
            if (enabled) {
                if (result == "none") {
                    web.requestFocus()
                    dispatchWebPlayerKey(web, KeyEvent.KEYCODE_TAB)
                }
                transportToast = (transportToast.first + 1) to
                    if (result == "none") "NAVEGAÇÃO ATIVA · CONTROLES DO PROVEDOR · OK CONFIRMA"
                    else "NAVEGAÇÃO ATIVA · " + result.removePrefix("focus:")
            }
        }
    }
    var cursorBackKeyConsumed by remember(grant.sessionToken) { mutableStateOf(false) }
    val fullscreenViewHolder = remember { arrayOfNulls<View>(1) }
    val fullscreenCallbackHolder = remember { arrayOfNulls<WebChromeClient.CustomViewCallback>(1) }
    fun clickVirtualPointer(): Boolean {
        val web = webHolder[0] ?: return false
        val root = webRootHolder[0] ?: return false
        val target = fullscreenViewHolder[0] ?: web
        val rootLocation = IntArray(2)
        val targetLocation = IntArray(2)
        root.getLocationOnScreen(rootLocation)
        target.getLocationOnScreen(targetLocation)
        val localX = (pointerX + rootLocation[0] - targetLocation[0])
            .coerceIn(1f, (target.width - 1).coerceAtLeast(1).toFloat())
        val localY = (pointerY + rootLocation[1] - targetLocation[1])
            .coerceIn(1f, (target.height - 1).coerceAtLeast(1).toFloat())
        val downTime = SystemClock.uptimeMillis()
        val down = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, localX, localY, 0)
        val up = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, localX, localY, 0)
        try {
            target.requestFocus()
            target.dispatchTouchEvent(down)
            target.dispatchTouchEvent(up)
        } finally {
            down.recycle()
            up.recycle()
        }
        autoplayNeedsClick = false
        return true
    }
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
        pointerViewHolder[0]?.let { pointer ->
            pointer.elevation = 100f * pointerDensity
            pointer.bringToFront()
        }
        if (activity != null) {
            if (wasWindowFullscreen) activity.window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        }
        webFullscreen = false
    }
    var showExitConfirm by remember(grant.sessionToken, grant.url) { mutableStateOf(false) }
    BackHandler(onBack = { if (webFullscreen) exitWebFullscreen() else showExitConfirm = true })
    BackHandler(enabled = showExitConfirm) { showExitConfirm = false }
    var continueActionFocused by remember(grant.sessionToken) { mutableStateOf(false) }
    var exitActionFocused by remember(grant.sessionToken) { mutableStateOf(false) }
    if (showExitConfirm) {
        Dialog(
            onDismissRequest = { showExitConfirm = false },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Column(
                Modifier.fillMaxWidth(0.72f).clip(RoundedCornerShape(20.dp))
                    .background(Color(0xFF171426)).border(2.dp, Color(0xFF9D3B91), RoundedCornerShape(20.dp))
                    .padding(28.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                androidx.tv.material3.Text(
                    "SAIR DO PLAYER?",
                    color = Color.White,
                    fontSize = 25.sp,
                    fontWeight = androidx.compose.ui.text.font.FontWeight.Bold,
                )
                androidx.tv.material3.Text(
                    "A transmissão será encerrada e você voltará à JOJO TV. Deseja sair agora?",
                    color = Color(0xFFCBC5D8),
                    fontSize = 16.sp,
                )
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    androidx.tv.material3.Button(
                        modifier = Modifier.weight(1f)
                            .onFocusChanged { continueActionFocused = it.isFocused }
                            .border(
                                width = if (continueActionFocused) 4.dp else 1.dp,
                                color = if (continueActionFocused) Color(0xFFFFD400) else Color(0xFF5A526B),
                                shape = RoundedCornerShape(12.dp),
                            ),
                        onClick = { showExitConfirm = false },
                    ) {
                        androidx.tv.material3.Text("CONTINUAR ASSISTINDO")
                    }
                    androidx.tv.material3.Button(
                        modifier = Modifier.weight(1f)
                            .onFocusChanged { exitActionFocused = it.isFocused }
                            .border(
                                width = if (exitActionFocused) 4.dp else 1.dp,
                                color = if (exitActionFocused) Color(0xFFFFD400) else Color(0xFF5A526B),
                                shape = RoundedCornerShape(12.dp),
                            ),
                        onClick = {
                            showExitConfirm = false
                            onExit()
                        },
                    ) {
                        androidx.tv.material3.Text("SAIR E VOLTAR À TV")
                    }
                }
            }
        }
    }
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
    DisposableEffect(grant.sessionToken, effectivePlaybackType, effectivePlaybackUrl) {
        PlayerOverlayKeys.onToggle = { overlaysVisible = !overlaysVisible }
        PlayerCursorKeys.onKey = cursorHandler@{ event ->
            if (effectivePlaybackType != "iframe") {
                val exo = nativePlayerHolder[0] ?: return@cursorHandler false
                val code = event.keyCode
                if (showQualityDialog && code in setOf(
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                    KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE,
                )) return@cursorHandler false
                // OK e setas são tratados aqui mesmo quando o modo visual JOJO está desligado.
                val mine = code in setOf(
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
                    KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_PAGE_DOWN,
                    KeyEvent.KEYCODE_PROG_GREEN, KeyEvent.KEYCODE_PROG_YELLOW, KeyEvent.KEYCODE_PROG_BLUE,
                )
                if (!mine) return@cursorHandler false
                if (event.action == KeyEvent.ACTION_UP) {
                    if (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT || code == KeyEvent.KEYCODE_MEDIA_REWIND || code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
                        seekJob[0]?.cancel()
                        if (seekPreview != null) seekJob[0] = seekScope.launch { delay(350L); seekPreview?.let { exo.seekTo(it) }; seekPreview = null }
                    }
                    return@cursorHandler true
                }
                if (event.action != KeyEvent.ACTION_DOWN) return@cursorHandler true
                fun commitSeek() { seekJob[0]?.cancel(); seekPreview?.let { exo.seekTo(it) }; seekPreview = null }
                fun scheduleSeekCommit() {
                    seekJob[0]?.cancel()
                    seekJob[0] = seekScope.launch { delay(1800L); seekPreview?.let { exo.seekTo(it) }; seekPreview = null }
                }
                fun seekBy(deltaMs: Long, label: String) {
                    commitSeek()
                    val duration = exo.duration.takeIf { it > 0L }
                    var target = (exo.currentPosition + deltaMs).coerceAtLeast(0L)
                    if (duration != null) target = target.coerceAtMost((duration - 1000L).coerceAtLeast(0L))
                    exo.seekTo(target); nativeLabel = label; nativeKick += 1
                }
                val direction = when (code) {
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> -1L
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> 1L
                    else -> 0L
                }
                if (direction != 0L) {
                    if (!exo.isCurrentMediaItemSeekable) return@cursorHandler true
                    if (event.repeatCount == 0 || event.eventTime - lastSeekStep[0] >= 220L) {
                        val held = (event.eventTime - event.downTime).coerceAtLeast(0L)
                        val stepMs = when { event.repeatCount == 0 -> 10_000L; held < 2_000L -> 5_000L; held < 4_000L -> 15_000L; held < 7_000L -> 30_000L; else -> 60_000L }
                        lastSeekStep[0] = event.eventTime
                        val end = exo.duration.takeIf { it > 0L }?.let { (it - 1000L).coerceAtLeast(0L) } ?: Long.MAX_VALUE
                        val target = ((seekPreview ?: exo.currentPosition) + direction * stepMs).coerceIn(0L, end)
                        seekPreview = target
                        nativeLabel = (if (direction < 0L) "⏪ " else "⏩ ") + formatClock((target / 1000L).toInt())
                        nativeKick += 1
                    }
                    scheduleSeekCommit()
                    return@cursorHandler true
                }
                val step = 10_000L * (1 + (event.repeatCount / 4).coerceAtMost(5))
                when (code) {
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ->
                        if (event.repeatCount == 0) {
                            commitSeek()
                            val ended = exo.playbackState == Player.STATE_ENDED
                            val willPlay = ended || !exo.playWhenReady
                            if (ended) exo.seekTo(0L)
                            if (willPlay) exo.play() else exo.pause()
                            nativeLabel = if (willPlay) "▶ Reproduzindo" else "⏸ Pausado"
                            nativeKick += 1
                        }
                    KeyEvent.KEYCODE_MEDIA_PLAY -> { exo.play(); nativeLabel = "▶ Reproduzindo"; nativeKick += 1 }
                    KeyEvent.KEYCODE_MEDIA_PAUSE -> { exo.pause(); nativeLabel = "⏸ Pausado"; nativeKick += 1 }
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> seekBy(-step, "⏪ −" + step / 1000L + "s")
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> seekBy(step, "⏩ +" + step / 1000L + "s")
                    KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP -> seekBy(300_000L, "⏩ +5 min")
                    KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN -> seekBy(-300_000L, "⏪ −5 min")
                    KeyEvent.KEYCODE_DPAD_UP -> if (okRuNativePlayback) showQualityDialog = true else nativeKick += 1
                    KeyEvent.KEYCODE_DPAD_DOWN -> nativeBarVisible = false
                    KeyEvent.KEYCODE_PROG_YELLOW -> if (event.repeatCount == 0) {
                        val speeds = listOf(1f, 1.25f, 1.5f, 2f)
                        val current = speeds.indexOf(nativeSpeed).let { if (it < 0) 0 else it }
                        val next = speeds[(current + 1) % speeds.size]
                        exo.setPlaybackSpeed(next)
                        nativeSpeed = next
                        nativeLabel = "Velocidade " + next + "x"
                        nativeKick += 1
                    }
                    KeyEvent.KEYCODE_PROG_BLUE -> if (event.repeatCount == 0) {
                        jojoControlsEnabled = !jojoControlsEnabled
                        overlaysVisible = jojoControlsEnabled
                        nativeLabel = if (jojoControlsEnabled) "CONTROLES JOJO ATIVADOS" else "CONTROLES PADRÃO ATIVADOS"
                        nativeKick += 1
                    }
                    KeyEvent.KEYCODE_PROG_GREEN -> if (event.repeatCount == 0 && !finishNotified) {
                        finishNotified = true
                        finishCallbackNow.value()
                    }
                }
                return@cursorHandler true
            }
            val blueKey = event.keyCode == KeyEvent.KEYCODE_PROG_BLUE
            if (event.action == KeyEvent.ACTION_UP) {
                if (event.keyCode == KeyEvent.KEYCODE_BACK || event.keyCode == KeyEvent.KEYCODE_ESCAPE) {
                    val consumed = cursorBackKeyConsumed
                    cursorBackKeyConsumed = false
                    if (consumed) return@cursorHandler true
                }
                if (webNavMode && event.keyCode in setOf(
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                    KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE,
                )) return@cursorHandler true
                if (isOkRu && okRuNavMode && event.keyCode in setOf(
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                )) return@cursorHandler false
                if (isOkRu && com.jojo.tv.BuildConfig.DEBUG && (event.keyCode == KeyEvent.KEYCODE_PROG_GREEN || event.keyCode == KeyEvent.KEYCODE_PROG_RED)) return@cursorHandler true
                if (isBilibili && bilibiliNavMode && event.keyCode in setOf(
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                )) return@cursorHandler true
                return@cursorHandler pointerMode || blueKey || transportKeyFor(event.keyCode, isOkRu, isBilibili) != null
            }
            if (event.action != KeyEvent.ACTION_DOWN) return@cursorHandler false

            if (isOkRu && com.jojo.tv.BuildConfig.DEBUG && event.repeatCount == 0 && event.keyCode == KeyEvent.KEYCODE_PROG_RED) {
                val web = webHolder[0] ?: return@cursorHandler true
                web.evaluateJavascript(transportScript("diag")) { raw ->
                    transportToast = (transportToast.first + 1) to raw?.trim('"').orEmpty().take(900)
                }
                return@cursorHandler true
            }
            if (isOkRu && com.jojo.tv.BuildConfig.DEBUG && event.repeatCount == 0 && event.keyCode == KeyEvent.KEYCODE_PROG_GREEN) {
                val web = webHolder[0] ?: return@cursorHandler true
                transportMode = (transportMode + 1) % 4
                web.settings.userAgentString = if (transportMode == 2) {
                    "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"
                } else ""
                if (transportMode == 0 || transportMode == 2) web.loadUrl(grant.url)
                transportToast = (transportToast.first + 1) to when (transportMode) {
                    0 -> "Modo 0: controle JS do vídeo selecionado (recarregando)"
                    1 -> "Modo 1: OK envia toque no centro do player"
                    2 -> "Modo 2: User-Agent móvel (recarregando)"
                    else -> "Modo 3: setas e OK passam à WebView"
                }
                return@cursorHandler true
            }

            if (blueKey) {
                jojoControlsEnabled = !jojoControlsEnabled
                overlaysVisible = jojoControlsEnabled
                setWebNavMode(jojoControlsEnabled)
                transportToast = (transportToast.first + 1) to
                    if (jojoControlsEnabled) "CONTROLES JOJO ATIVADOS · SETAS E OK PARA NAVEGAR"
                    else "CONTROLES PADRÃO ATIVADOS"
                return@cursorHandler true
            }
            if (webNavMode) {
                val web = webHolder[0] ?: return@cursorHandler true
                when (event.keyCode) {
                    KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
                        cursorBackKeyConsumed = true
                        if (webFullscreen) exitWebFullscreen() else setWebNavMode(false)
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                        val keyCode = event.keyCode
                        val repeatCount = event.repeatCount
                        val command = when (keyCode) {
                            KeyEvent.KEYCODE_DPAD_UP -> "up"
                            KeyEvent.KEYCODE_DPAD_DOWN -> "down"
                            KeyEvent.KEYCODE_DPAD_LEFT -> "left"
                            else -> "right"
                        }
                        if (isOkRu && keyCode in setOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) {
                            web.evaluateJavascript(okRuQualityNavScript(command)) { raw ->
                                val result = raw?.trim('"').orEmpty()
                                if (result == "none") {
                                    web.evaluateJavascript(webPlayerNavScript(command)) { nav ->
                                        val moved = nav?.trim('"').orEmpty()
                                        if (moved == "none") dispatchWebPlayerKey(web, keyCode)
                                        else transportToast = (transportToast.first + 1) to moved.removePrefix("focus:")
                                    }
                                } else {
                                    transportToast = (transportToast.first + 1) to
                                        if (result.startsWith("moved:")) "QUALIDADE · " + result.substringAfter(':') else result
                                }
                            }
                        } else if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) {
                            val dir = if (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) 1 else -1
                            web.evaluateJavascript(webPlayerNavScript("kind")) { raw ->
                                when (raw?.trim('"')) {
                                    "slider" -> {
                                        // A barra do provedor trata a seta; depois mostramos a nossa barra de progresso.
                                        dispatchWebPlayerKey(web, keyCode)
                                        web.postDelayed({ refreshTransportBar(web, kick = true) }, 250L)
                                    }
                                    // Nenhum botão em foco: ← → avançam/voltam o vídeo, como no modo normal.
                                    "none" -> seekWithBar(web, dir, repeatCount)
                                    else -> web.evaluateJavascript(webPlayerNavScript(command)) { nav ->
                                        val moved = nav?.trim('"').orEmpty()
                                        if (moved == "none") seekWithBar(web, dir, repeatCount)
                                        else transportToast = (transportToast.first + 1) to moved.removePrefix("focus:")
                                    }
                                }
                            }
                        } else {
                            web.evaluateJavascript(webPlayerNavScript(command)) { raw ->
                                val moved = raw?.trim('"').orEmpty()
                                if (moved == "none") dispatchWebPlayerKey(web, keyCode)
                                else transportToast = (transportToast.first + 1) to moved.removePrefix("focus:")
                            }
                        }
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                        web.evaluateJavascript(webPlayerNavScript("activate")) { raw ->
                            val result = raw?.trim('"').orEmpty()
                            when {
                                result == "none" || result == "slider" -> dispatchWebPlayerKey(web, KeyEvent.KEYCODE_DPAD_CENTER)
                                else -> transportToast = (transportToast.first + 1) to result.removePrefix("activated:")
                            }
                        }
                        return@cursorHandler true
                    }
                }
            }
            if (isOkRu && okRuNavMode) {
                when (event.keyCode) {
                    KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
                        cursorBackKeyConsumed = true
                        setOkRuNavMode(false)
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                        // false encaminha DOWN e UP ao WebView; o Chromium cuida do foco e do clique.
                        return@cursorHandler false
                    }
                }
            }
            if (isBilibili && bilibiliNavMode) {
                val web = webHolder[0] ?: return@cursorHandler true
                when (event.keyCode) {
                    KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
                        cursorBackKeyConsumed = true
                        setBilibiliNavMode(false)
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_UP -> {
                        web.evaluateJavascript(bilibiliNavScript("prev")) { raw ->
                            if (raw?.trim('"') == "none") dispatchBilibiliTab(web, backwards = true)
                        }
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_DOWN -> {
                        web.evaluateJavascript(bilibiliNavScript("next")) { raw ->
                            if (raw?.trim('"') == "none") dispatchBilibiliTab(web, backwards = false)
                        }
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                        val direction = if (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) 1 else -1
                        val step = 10 * (1 + (event.repeatCount / 4).coerceAtMost(5)) * direction
                        web.evaluateJavascript(bilibiliNavScript("kind")) { raw ->
                            when (raw?.trim('"')) {
                                "slider" -> web.evaluateJavascript(transportScript("seek", step)) { result ->
                                    if (result?.trim('"').orEmpty().startsWith("seek-requested:")) {
                                        refreshTransportBar(web, kick = true)
                                    }
                                }
                                "control" -> web.evaluateJavascript(
                                    bilibiliNavScript(if (direction > 0) "next" else "prev"), null
                                )
                                "native" -> dispatchBilibiliKey(
                                    web,
                                    if (direction > 0) KeyEvent.KEYCODE_DPAD_RIGHT else KeyEvent.KEYCODE_DPAD_LEFT,
                                )
                                else -> web.evaluateJavascript(transportScript("seek", step)) { result ->
                                    if (result?.trim('"').orEmpty().startsWith("seek-requested:")) {
                                        refreshTransportBar(web, kick = true)
                                    }
                                }
                            }
                        }
                        return@cursorHandler true
                    }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                        web.evaluateJavascript(bilibiliNavScript("activate")) { raw ->
                            when (raw?.trim('"')) {
                                "native" -> dispatchBilibiliKey(web, KeyEvent.KEYCODE_DPAD_CENTER)
                                "none" -> web.evaluateJavascript(transportScript("toggle")) { result ->
                                    when (result?.trim('"')) {
                                        "play-requested", "pause-requested", "play-error" ->
                                            refreshTransportBar(web, kick = true)
                                        "none" -> dispatchBilibiliKey(web, KeyEvent.KEYCODE_DPAD_CENTER)
                                    }
                                }
                            }
                        }
                        return@cursorHandler true
                    }
                    else -> {
                        val command = transportKeyFor(event.keyCode, false, true) ?: return@cursorHandler false
                        if (event.repeatCount == 0 || command.first == "seek") {
                            val step = if (kotlin.math.abs(command.second) <= 15) {
                                command.second * (1 + (event.repeatCount / 4).coerceAtMost(5))
                            } else command.second
                            web.evaluateJavascript(transportScript(command.first, step)) { raw ->
                                val result = raw?.trim('"').orEmpty()
                                if (result == "play-requested" || result == "pause-requested" ||
                                    result.startsWith("seek-requested:")) {
                                    refreshTransportBar(web, kick = true)
                                }
                            }
                        }
                        return@cursorHandler true
                    }
                }
            }
            if (!pointerMode) {
                if (autoplayNeedsClick && event.keyCode in setOf(
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                )) {
                    val web = webHolder[0] ?: return@cursorHandler true
                    web.evaluateJavascript(FIND_PLAY_JS) { raw ->
                        val spot = raw?.trim('"').orEmpty().split(',').mapNotNull { it.toFloatOrNull() }
                        if (spot.size == 4 && spot[2] > 0f && spot[3] > 0f) {
                            tapWebView(web, spot[0] / spot[2] * web.width, spot[1] / spot[3] * web.height)
                        } else {
                            dispatchWebPlayerKey(web, KeyEvent.KEYCODE_DPAD_CENTER)
                        }
                        autoplayNeedsClick = false
                        transportToast = (transportToast.first + 1) to "INICIANDO TRANSMISSÃO…"
                    }
                    return@cursorHandler true
                }
                if (isOkRu && com.jojo.tv.BuildConfig.DEBUG && transportMode == 3 && transportKeyFor(event.keyCode, true) != null) return@cursorHandler false
                val command = transportKeyFor(event.keyCode, isOkRu, isBilibili) ?: return@cursorHandler false
                val web = webHolder[0] ?: return@cursorHandler true
                if (event.repeatCount == 0 || command.first == "seek") {
                    // Segurar ← ou → acelera (10s, 20s, … até 60s); CH± já é pulo de 5 minutos.
                    val step = if (kotlin.math.abs(command.second) <= 15) command.second * (1 + (event.repeatCount / 4).coerceAtMost(5)) else command.second
                    web.evaluateJavascript(transportScript(command.first, step)) { raw ->
                        val result = raw?.trim('"').orEmpty()
                        when {
                            result == "play-requested" || result == "pause-requested" || result == "play-error" -> refreshTransportBar(web, kick = true)
                            result.startsWith("seek-requested:") -> refreshTransportBar(web, kick = true)
                            result == "none" -> {
                                // Ainda não há <video> na página: o OK vira um toque no centro do player para iniciá-lo.
                                webRootHolder[0]?.let { r -> tapWebView(web, r.width / 2f, r.height / 2f) }
                                transportToast = (transportToast.first + 1) to "Iniciando o vídeo…"
                            }
                        }
                    }
                }
                return@cursorHandler true
            }

            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_UP,
                KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_DPAD_RIGHT -> {
                    val web = webHolder[0] ?: return@cursorHandler true
                    val keyCode = event.keyCode
                    val repeatCount = event.repeatCount
                    if (isOkRu && keyCode in setOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) {
                        val command = if (keyCode == KeyEvent.KEYCODE_DPAD_UP) "up" else "down"
                        web.evaluateJavascript(okRuQualityNavScript(command)) { raw ->
                            val result = raw?.trim('"').orEmpty()
                            if (result == "none") {
                                moveVirtualPointer(keyCode, repeatCount)
                            } else if (result.startsWith("moved:")) {
                                transportToast = (transportToast.first + 1) to
                                    "QUALIDADE · " + result.substringAfter(':')
                            }
                        }
                    } else {
                        moveVirtualPointer(keyCode, repeatCount)
                    }
                    return@cursorHandler true
                }
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                    val web = webHolder[0] ?: return@cursorHandler true
                    if (isOkRu) {
                        web.evaluateJavascript(okRuQualityNavScript("activate")) { raw ->
                            val result = raw?.trim('"').orEmpty()
                            if (result.startsWith("more:")) {
                                transportToast = (transportToast.first + 1) to
                                    "OUTRAS QUALIDADES · ↑/↓ PARA ESCOLHER · OK CONFIRMA"
                            } else if (result.startsWith("back:")) {
                                transportToast = (transportToast.first + 1) to "MENU DE QUALIDADE"
                            } else if (result.startsWith("activated:")) {
                                transportToast = (transportToast.first + 1) to
                                    "QUALIDADE SELECIONADA · " + result.substringAfter(':')
                            } else {
                                clickVirtualPointer()
                            }
                        }
                    } else {
                        clickVirtualPointer()
                    }
                    return@cursorHandler true
                }
                KeyEvent.KEYCODE_BACK,
                KeyEvent.KEYCODE_ESCAPE -> {
                    cursorBackKeyConsumed = true
                    if (webFullscreen) exitWebFullscreen() else setPointerMode(false)
                    return@cursorHandler true
                }
                else -> return@cursorHandler true
            }
        }
        onDispose {
            PlayerOverlayKeys.onToggle = null
            PlayerCursorKeys.onKey = null
            pointerViewHolder[0]?.visibility = View.GONE
        }
    }
    LaunchedEffect(transportKick) {
        if (transportKick == 0) return@LaunchedEffect
        transportBarVisible = true
        delay(4000)
        transportBarVisible = false
    }
    LaunchedEffect(transportBarVisible) {
        while (transportBarVisible) {
            delay(1000)
            webHolder[0]?.let { refreshTransportBar(it, kick = false) }
        }
    }
    LaunchedEffect(transportToast.first) {
        if (transportToast.second.isBlank()) return@LaunchedEffect
        delay(if (transportToast.second.startsWith("diag ")) 12_000 else 1800)
        transportToast = transportToast.first to ""
    }
    // Autoplay web: uma tentativa play e um único toque de fallback, sem cliques repetidos.
    LaunchedEffect(grant.url, pageLoading, okRuResolving, okRuNativePlayback) {
        if (grant.type != "iframe" || pageLoading || okRuResolving || okRuNativePlayback) return@LaunchedEffect
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val web = webHolder[0] ?: return@LaunchedEffect
        val root = webRootHolder[0] ?: return@LaunchedEffect
        if (root.width <= 0 || root.height <= 0) return@LaunchedEffect

        val initialSeekSeconds = (grant.startPositionMillis / 1000L)
            .coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        if (isOkRu && initialSeekSeconds > 0) {
            for (attempt in 0 until 6) {
                val seekResult = web.evalString(transportScript("seek", initialSeekSeconds))
                if (seekResult.startsWith("seek-requested:")) break
                delay(300L)
            }
        }

        if (webFullscreen || webNavMode) return@LaunchedEffect

        var state = "none"
        if (isOkRu) {
            // OK.ru pode montar o vídeo depois do onPageFinished. Fazemos sondagens curtas
            // e limitadas durante a abertura, em vez de deixar um MutationObserver global
            // examinando o DOM inteiro durante toda a reprodução.
            var playRequested = false
            for (attempt in 0 until 8) {
                state = web.evalString(transportScript("state"))
                if (state == "playing" || (state == "none" && audio?.isMusicActive == true)) {
                    autoplayNeedsClick = false
                    return@LaunchedEffect
                }
                if (state == "paused" && !playRequested) {
                    web.evalString(transportScript("play"))
                    playRequested = true
                } else if (state == "none") {
                    playRequested = false
                }
                delay(400L)
            }
        } else {
            delay(700L)
            state = web.evalString(transportScript("state"))
            if (state == "playing" || (state == "none" && audio?.isMusicActive == true)) {
                autoplayNeedsClick = false
                return@LaunchedEffect
            }
            web.evalString(transportScript("play"))
            delay(1000L)
            state = web.evalString(transportScript("state"))
            if (state == "playing" || (state == "none" && audio?.isMusicActive == true)) {
                autoplayNeedsClick = false
                return@LaunchedEffect
            }
        }

        val spot = web.evalString(FIND_PLAY_JS).split(',').mapNotNull { it.toFloatOrNull() }
        if (spot.size == 4 && spot[2] > 0f && spot[3] > 0f) {
            tapWebView(web, spot[0] / spot[2] * web.width, spot[1] / spot[3] * web.height)
            delay(1500L)
        }

        state = web.evalString(transportScript("state"))
        val playing = state == "playing" || (state == "none" && audio?.isMusicActive == true)
        autoplayNeedsClick = !playing
        if (!playing) {
            transportToast = (transportToast.first + 1) to "O PROVEDOR BLOQUEOU O AUTOPLAY · PRESSIONE OK PARA INICIAR"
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
            // O script é específico da tela JOJO WATCH; não injeta CSS nem varre o DOM do OK.ru.
            if (!isOkRu) web.evaluateJavascript(overlayScript(hide = !overlaysVisible, focus = overlaysVisible), null)
        }
        hintVisible = true
        delay(4000)
        hintVisible = false
    }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        when (effectivePlaybackType) {
            "mp4", "file", "hls", "dash" -> {
                val player = remember(effectivePlaybackUrl, effectivePlaybackType, mediaHttpClient, okRuNativePlayback) {
                    val targetBufferBytes = when {
                        isProtectedPpvPlayback && memoryClassMb <= 128 -> 24 * 1024 * 1024
                        isProtectedPpvPlayback && memoryClassMb <= 256 -> 40 * 1024 * 1024
                        isProtectedPpvPlayback -> 64 * 1024 * 1024
                        memoryClassMb <= 128 -> 24 * 1024 * 1024
                        memoryClassMb <= 256 -> 32 * 1024 * 1024
                        else -> 48 * 1024 * 1024
                    }
                    val loadControl = androidx.media3.exoplayer.DefaultLoadControl.Builder()
                        // PPV recebe uma reserva um pouco maior contra oscilações de rede,
                        // mas continua limitado pela classe de memória da TV Box.
                        .setBufferDurationsMs(
                            if (isProtectedPpvPlayback) 25_000 else 25_000,
                            60_000,
                            if (isProtectedPpvPlayback) 3_000 else 5_000,
                            if (isProtectedPpvPlayback) 8_000 else 12_000,
                        )
                        .setTargetBufferBytes(targetBufferBytes)
                        .setPrioritizeTimeOverSizeThresholds(false)
                        .build()
                    val okRuMaxHeight = if (okRuQualityCap == OkRuStreamResolver.AUTO) 720 else okRuQualityCap
                    val isAdaptiveMedia = effectivePlaybackType == "hls" || effectivePlaybackType == "dash"
                    val maxVideoHeight = when {
                        okRuNativePlayback -> okRuMaxHeight
                        isAdaptiveMedia && isProtectedPpvPlayback -> adaptiveVideoMaxHeight
                        else -> maxDisplayHeight
                    }
                    val maxVideoWidth = if (okRuNativePlayback) {
                        okRuMaxHeight * 16 / 9
                    } else if (isAdaptiveMedia) {
                        minOf(maxDisplayWidth, maxVideoHeight * 16 / 9)
                    } else {
                        maxDisplayWidth
                    }
                    val trackSelector = DefaultTrackSelector(context).apply {
                        setParameters(
                            buildUponParameters()
                                .setMaxVideoSize(maxVideoWidth, maxVideoHeight)
                                .build()
                        )
                    }
                    val renderersFactory = DefaultRenderersFactory(context)
                        .setEnableDecoderFallback(true)
                    val okRuHeaders = if (okRuNativePlayback) {
                        mapOf(
                            "User-Agent" to OkRuStreamResolver.USER_AGENT,
                            "Referer" to "${OkRuStreamResolver.ORIGIN}/",
                            "Origin" to OkRuStreamResolver.ORIGIN,
                        )
                    } else emptyMap()
                    val mediaDataSourceFactory = OkHttpDataSource.Factory(mediaHttpClient)
                        .setDefaultRequestProperties(okRuHeaders)
                    val mediaSourceFactory = DefaultMediaSourceFactory(context)
                        .setDataSourceFactory(mediaDataSourceFactory)
                    ExoPlayer.Builder(context, renderersFactory)
                        .setTrackSelector(trackSelector)
                        .setMediaSourceFactory(mediaSourceFactory)
                        .setLoadControl(loadControl)
                        .build().apply {
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(C.USAGE_MEDIA)
                                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                                .build(),
                            true,
                        )
                        setHandleAudioBecomingNoisy(true)
                        setSeekForwardIncrementMs(30_000L)
                        setSeekBackIncrementMs(15_000L)
                        val itemBuilder = MediaItem.Builder().setUri(effectivePlaybackUrl)
                        when (effectivePlaybackType) {
                            "hls" -> itemBuilder.setMimeType("application/x-mpegURL")
                            "dash" -> itemBuilder.setMimeType("application/dash+xml")
                            "mp4" -> itemBuilder.setMimeType("video/mp4")
                            else -> Unit
                        }
                        if (effectivePlaybackType == "hls" || effectivePlaybackType == "dash") {
                            itemBuilder.setLiveConfiguration(
                                MediaItem.LiveConfiguration.Builder()
                                    // Mantém a transmissão perto do ao-vivo. O perfil antigo
                                    // deixava o PPV deliberadamente 20–45s atrás da origem.
                                    .setTargetOffsetMs(if (isProtectedPpvPlayback) 12_000L else 30_000L)
                                    .setMinOffsetMs(if (isProtectedPpvPlayback) 6_000L else 20_000L)
                                    .setMaxOffsetMs(if (isProtectedPpvPlayback) 20_000L else 45_000L)
                                    .setMinPlaybackSpeed(if (isProtectedPpvPlayback) 0.98f else 0.97f)
                                    .setMaxPlaybackSpeed(1.02f)
                                    .build()
                            )
                        }
                        setMediaItem(itemBuilder.build())
                        if (resumePositionMs > 0L) seekTo(resumePositionMs)
                        prepare()
                        playWhenReady = true
                        play()
                    }
                }
                DisposableEffect(player) {
                    nativePlayerHolder[0] = player
                    var bufferingStartedAtMs = 0L
                    val listener = object : Player.Listener, AnalyticsListener {
                        override fun onPlaybackStateChanged(playbackState: Int) {
                            nativeBuffering = playbackState == Player.STATE_BUFFERING ||
                                playbackState == Player.STATE_IDLE
                            if (playbackState == Player.STATE_BUFFERING) {
                                if (bufferingStartedAtMs == 0L) {
                                    bufferingStartedAtMs = SystemClock.elapsedRealtime()
                                    nativeBufferingCount += 1
                                }
                                diagnosticStatusNow.value("BUFFERING")
                            }
                            if (playbackState == Player.STATE_READY && bufferingStartedAtMs > 0L) {
                                nativeBufferingTotalMs += (SystemClock.elapsedRealtime() - bufferingStartedAtMs).coerceAtLeast(0L)
                                bufferingStartedAtMs = 0L
                            }
                            when (playbackState) {
                                Player.STATE_READY -> {
                                    nativeError = ""
                                    nativeBuffering = false
                                    diagnosticStatusNow.value("PLAYER_READY")
                                    if (!player.isPlaying && player.playWhenReady) player.play()
                                }
                                Player.STATE_ENDED -> {
                                    nativeBuffering = false
                                    if (jojoPlayerEnabledNow.value && !finishNotified) {
                                        finishNotified = true
                                        finishCallbackNow.value()
                                    } else {
                                        nativeError = "A transmissão terminou."
                                    }
                                }
                            }
                        }

                        override fun onIsPlayingChanged(isPlaying: Boolean) {
                            nativeIsPlaying = isPlaying
                            if (isPlaying) diagnosticStatusNow.value("PLAYING")
                        }

                        override fun onPlayerError(error: PlaybackException) {
                            nativeBuffering = false
                            if (okRuNativePlayback) {
                                if (okRuResolvedType == "hls" && !okRuHlsFailed) {
                                    resumePositionMs = player.currentPosition.coerceAtLeast(0L)
                                    okRuHlsFailed = true
                                    okRuResolvedUrl = ""
                                    nativeError = ""
                                    nativeLabel = "HLS falhou · tentando MP4…"
                                    transportToast = (transportToast.first + 1) to "HLS falhou · tentando MP4"
                                    return
                                }
                                okRuResolveError = error.localizedMessage ?: "Falha ao reproduzir o arquivo direto."
                                okRuResolvedUrl = ""
                                nativeError = "O fluxo direto do OK.ru falhou. Voltando ao player incorporado."
                                transportToast = (transportToast.first + 1) to "Falha no fluxo direto · voltando ao embed OK.ru"
                                return
                            }
                            nativeLastLoadError = error.javaClass.simpleName
                            nativeError = error.localizedMessage
                                ?: error.cause?.localizedMessage
                                ?: "O player não conseguiu iniciar esta transmissão."
                            diagnosticStatusNow.value("ERROR: $nativeError")
                        }

                        override fun onVideoDecoderInitialized(
                            eventTime: AnalyticsListener.EventTime,
                            decoderName: String,
                            initializedTimestampMs: Long,
                            initializationDurationMs: Long,
                        ) {
                            val type = when {
                                decoderName.contains("c2.android", true) || decoderName.contains("omx.google", true) -> "SW"
                                decoderName.contains("c2.", true) || decoderName.contains("omx.", true) -> "HW/DEVICE"
                                else -> "UNKNOWN"
                            }
                            nativeDecoder = "$type · $decoderName (${initializationDurationMs}ms)"
                        }

                        override fun onVideoSizeChanged(eventTime: AnalyticsListener.EventTime, videoSize: VideoSize) {
                            nativeResolution = if (videoSize.width > 0 && videoSize.height > 0) {
                                "${videoSize.width}x${videoSize.height}"
                            } else "—"
                        }

                        private var droppedFrameWindowCount = 0
                        private var droppedFrameWindowStartedAt = SystemClock.elapsedRealtime()

                        override fun onDroppedVideoFrames(
                            eventTime: AnalyticsListener.EventTime,
                            droppedFrames: Int,
                            elapsedMs: Long,
                        ) {
                            val dropped = droppedFrames.coerceAtLeast(0)
                            nativeDroppedFrames += dropped

                            // Só ajusta fluxos adaptativos. Um MP4 fixo não possui outra
                            // resolução para selecionar; HLS/DASH pode cair para 720p/480p
                            // quando o decoder da TV começa a descartar quadros.
                            if (isProtectedPpvPlayback &&
                                (effectivePlaybackType == "hls" || effectivePlaybackType == "dash") &&
                                !okRuNativePlayback && player.isPlaying
                            ) {
                                droppedFrameWindowCount += dropped
                                val now = SystemClock.elapsedRealtime()
                                if (now - droppedFrameWindowStartedAt >= 8_000L) {
                                    val sustainedDrops = droppedFrameWindowCount >= 20
                                    droppedFrameWindowCount = 0
                                    droppedFrameWindowStartedAt = now
                                    if (sustainedDrops && adaptiveVideoMaxHeight > 480) {
                                        val nextHeight = if (adaptiveVideoMaxHeight > 720) 720 else 480
                                        adaptiveVideoMaxHeight = nextHeight
                                        player.trackSelectionParameters = player.trackSelectionParameters
                                            .buildUpon()
                                            .setMaxVideoSize(
                                                minOf(maxDisplayWidth, nextHeight * 16 / 9),
                                                nextHeight,
                                            )
                                            .build()
                                        nativeLabel = "AJUSTANDO FLUIDEZ · ${nextHeight}P"
                                        nativeKick += 1
                                    }
                                }
                            }
                        }

                        override fun onBandwidthEstimate(
                            eventTime: AnalyticsListener.EventTime,
                            totalLoadTimeMs: Int,
                            totalBytesLoaded: Long,
                            bitrateEstimate: Long,
                        ) {
                            if (bitrateEstimate > 0L) nativeBandwidthBps = bitrateEstimate
                        }

                        override fun onLoadError(
                            eventTime: AnalyticsListener.EventTime,
                            loadEventInfo: androidx.media3.exoplayer.source.LoadEventInfo,
                            mediaLoadData: androidx.media3.exoplayer.source.MediaLoadData,
                            error: IOException,
                            wasCanceled: Boolean,
                        ) {
                            if (!wasCanceled) nativeLastLoadError = error.javaClass.simpleName
                        }
                    }
                    player.addListener(listener)
                    player.addAnalyticsListener(listener)
                    onDispose {
                        nativePlayerHolder[0] = null
                        player.removeListener(listener)
                        player.removeAnalyticsListener(listener)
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
                LaunchedEffect(player, effectivePlaybackUrl) {
                    // A barra JOJO precisa conhecer posição/duração desde o início,
                    // mesmo quando o modo extra de controles ainda está desligado.
                    while (true) {
                        nativePosition = player.currentPosition.coerceAtLeast(0L)
                        nativeDuration = player.duration.takeIf { it > 0L } ?: 0L
                        nativeBuffered = player.bufferedPosition.coerceAtLeast(0L)
                        // Atualiza a barra a cada 2s; um polling por segundo não melhora
                        // o controle remoto e força recomposição constante em TV Box modesta.
                        delay(2000L)
                    }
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
                            useController = false
                            isFocusable = true
                            isFocusableInTouchMode = true
                            post { requestFocus() }
                            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                            setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                            keepScreenOn = true
                            this.player = player
                        }
                    },
                    update = {
                        it.player = player
                        it.useController = false
                    },
                )
                if (nativeBarVisible || !nativeIsPlaying) {
                    // Uma única interface JOJO: sem chips/botões brancos duplicados
                    // sobre o vídeo. A qualidade continua acessível pela seta para cima.
                    Column(
                        Modifier.align(Alignment.BottomCenter).fillMaxWidth(0.88f).padding(bottom = 30.dp)
                            .background(Color(0xE6080812), RoundedCornerShape(16.dp)).padding(horizontal = 24.dp, vertical = 14.dp),
                        verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp),
                    ) {
                        val elapsed = ((seekPreview ?: nativePosition) / 1000L).toInt()
                        val total = (nativeDuration / 1000L).toInt()
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            androidx.tv.material3.Text(
                                nativeLabel.ifBlank { if (nativeIsPlaying) "▶ Reproduzindo" else "⏸ Pausado" } +
                                    if (nativeSpeed != 1f) "  ·  " + nativeSpeed + "x" else "",
                                color = Color.White, fontSize = 20.sp, modifier = Modifier.weight(1f),
                            )
                            androidx.tv.material3.Text(
                                formatClock(elapsed) + if (total > 0) " / " + formatClock(total) + "  ·  faltam " + formatClock(total - elapsed) else "  ·  ao vivo",
                                color = Color(0xFFB8B3D1), fontSize = 16.sp,
                            )
                        }
                        Box(Modifier.fillMaxWidth().height(10.dp).background(Color(0x33FFFFFF), RoundedCornerShape(5.dp))) {
                            if (nativeDuration > 0L) {
                                Box(
                                    Modifier.fillMaxWidth((nativeBuffered.toFloat() / nativeDuration).coerceIn(0f, 1f)).fillMaxHeight()
                                        .background(Color(0x55FFFFFF), RoundedCornerShape(5.dp))
                                )
                                Box(
                                    Modifier.fillMaxWidth(((seekPreview ?: nativePosition).toFloat() / nativeDuration).coerceIn(0.01f, 1f)).fillMaxHeight()
                                        .background(Color(0xFFE72ABF), RoundedCornerShape(5.dp))
                                )
                            }
                        }
                        androidx.tv.material3.Text(
                            "OK pausa · ← → voltar/avançar (segure acelera) · CH± 5 min · AMARELO velocidade · VERDE finalizar e avaliar",
                            color = Color(0xFF9A95B8), fontSize = 12.sp,
                        )
                    }
                }
                if (showQualityDialog && okRuNativePlayback) {
                    Dialog(onDismissRequest = { showQualityDialog = false }) {
                        Column(
                            Modifier.fillMaxWidth(0.72f).clip(RoundedCornerShape(18.dp))
                                .background(Color(0xFF171426)).padding(24.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            androidx.tv.material3.Text("ESCOLHER QUALIDADE", color = Color.White, fontSize = 22.sp)
                            androidx.tv.material3.Text(
                                "O OK.ru só oferece as resoluções disponíveis para este vídeo.",
                                color = Color(0xFFCBC5D8), fontSize = 14.sp,
                            )
                            listOf(OkRuStreamResolver.AUTO, 360, 480, 720, 1080).forEach { height ->
                                androidx.tv.material3.Button(
                                    modifier = Modifier.fillMaxWidth().then(
                                        if (height == OkRuStreamResolver.AUTO) Modifier.focusRequester(qualityFirstFocusRequester)
                                        else Modifier
                                    ),
                                    onClick = {
                                        resumePositionMs = nativePlayerHolder[0]?.currentPosition?.coerceAtLeast(0L) ?: resumePositionMs
                                        showQualityDialog = false
                                        okRuHlsFailed = false
                                        okRuQualityCap = height
                                        nativeLabel = if (height == OkRuStreamResolver.AUTO) "Voltando ao modo automático…" else "Trocando para até ${height}p…"
                                    },
                                ) {
                                    androidx.tv.material3.Text(
                                        (if (okRuQualityCap == height) "✓ " else "") + if (height == OkRuStreamResolver.AUTO) "Automático" else "${height}p"
                                    )
                                }
                            }
                            androidx.tv.material3.Button(
                                modifier = Modifier.fillMaxWidth(),
                                onClick = { showQualityDialog = false },
                            ) { androidx.tv.material3.Text("CANCELAR") }
                        }
                    }
                }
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
                if (isOkRu && okRuResolving) {
                    Column(
                        modifier = Modifier.align(Alignment.Center),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        AndroidView(
                            modifier = Modifier.size(42.dp),
                            factory = { viewContext -> ProgressBar(viewContext).apply { isIndeterminate = true } },
                        )
                        androidx.tv.material3.Text("Preparando reprodução nativa do OK.ru em HD…", color = Color.White)
                    }
                } else {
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
                                isFocusable = true
                                isFocusableInTouchMode = true
                                settings.cacheMode = android.webkit.WebSettings.LOAD_DEFAULT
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
                                        pageLoading = newProgress < 100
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
                                        pointerViewHolder[0]?.let { pointer ->
                                            pointer.elevation = 100f * pointerDensity
                                            pointer.bringToFront()
                                        }
                                    }

                                    override fun onHideCustomView() {
                                        exitWebFullscreen()
                                    }
                                }
                                webViewClient = object : WebViewClient() {
                                    override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                                        pageLoading = true
                                        webError = ""
                                        diagnosticStatusNow.value("LOADING")
                                    }

                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        pageLoading = false
                                        diagnosticStatusNow.value("PAGE_LOADED")
                                        view?.requestFocus()
                                        if (!isOkRu) {
                                            // Outros embeds mantêm o iniciador genérico. No OK.ru evitamos o
                                            // MutationObserver global e as varreduras da página de outro provedor.
                                            view?.evaluateJavascript(AUTO_START_VIDEO_JS, null)
                                            // O seletor Player → pertence apenas à página do JOJO WATCH.
                                            if (!overlaysVisibleNow.value) {
                                                view?.evaluateJavascript(overlayScript(hide = true, focus = false), null)
                                            }
                                        }
                                    }

                                    override fun onReceivedError(
                                        view: WebView?,
                                        request: WebResourceRequest?,
                                        error: android.webkit.WebResourceError?,
                                    ) {
                                        if (request?.isForMainFrame == true) {
                                            pageLoading = false
                                            val description = error?.description?.toString().orEmpty()
                                            diagnosticStatusNow.value("ERROR: $description")
                                            webError = if (isOkRu) {
                                                "O OK.ru não conseguiu carregar este vídeo. Confira a conexão ou tente outra fonte."
                                            } else {
                                                "O provedor não conseguiu carregar o vídeo. Confira a conexão e tente novamente."
                                            }
                                        }
                                    }

                                    override fun onReceivedHttpError(
                                        view: WebView?,
                                        request: WebResourceRequest?,
                                        errorResponse: android.webkit.WebResourceResponse?,
                                    ) {
                                        if (request?.isForMainFrame == true) {
                                            val code = errorResponse?.statusCode ?: 0
                                            diagnosticStatusNow.value("HTTP $code")
                                        }
                                    }

                                    override fun onRenderProcessGone(
                                        view: WebView?,
                                        detail: RenderProcessGoneDetail?,
                                    ): Boolean {
                                        webRendererGone = true
                                        pageLoading = false
                                        val crashed = detail?.didCrash() == true
                                        webError = if (crashed) {
                                            "O processo do player Web caiu. Isso pode indicar pressão de memória ou falha do provedor. Saia e abra a fonte novamente."
                                        } else {
                                            "O Android encerrou o processo do player Web para recuperar recursos. Saia e abra a fonte novamente."
                                        }
                                        diagnosticStatusNow.value(if (crashed) "WEB_RENDERER_CRASHED" else "WEB_RENDERER_KILLED")
                                        view?.let { failed ->
                                            runCatching { (failed.parent as? ViewGroup)?.removeView(failed) }
                                            runCatching { failed.stopLoading(); failed.removeAllViews(); failed.destroy() }
                                            if (webHolder[0] === failed) webHolder[0] = null
                                        }
                                        return true
                                    }

                                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                                        val uri = request?.url ?: return true
                                        if (!request.isForMainFrame) return false
                                        val nextHost = uri.host?.lowercase().orEmpty()
                                        val allowed = nextHost in grant.allowedHosts ||
                                            (isOkRu && (nextHost == "ok.ru" || nextHost.endsWith(".ok.ru")))
                                        // No OK.ru, clicar no título/link do topo do player abriria a página completa e tiraria a pessoa do vídeo.
                                        if (isOkRu && request.hasGesture() && uri.path.orEmpty().let { !it.startsWith("/videoembed") }) return true
                                        return uri.scheme != "https" || !allowed
                                    }
                                }
                                loadUrl(grant.url)
                                post { requestFocus() }
                            }
                            root.addView(web)
                            val cursorDensity = webContext.resources.displayMetrics.density
                            val cursorView = object : View(webContext) {
                                private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                    color = android.graphics.Color.WHITE
                                    style = Paint.Style.FILL
                                }
                                private val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                    color = android.graphics.Color.BLACK
                                    style = Paint.Style.STROKE
                                    strokeWidth = 5f * cursorDensity
                                }
                                private val arrow = Path().apply {
                                    moveTo(8f * cursorDensity, 5f * cursorDensity)
                                    lineTo(8f * cursorDensity, 58f * cursorDensity)
                                    lineTo(23f * cursorDensity, 43f * cursorDensity)
                                    lineTo(38f * cursorDensity, 69f * cursorDensity)
                                    lineTo(52f * cursorDensity, 61f * cursorDensity)
                                    lineTo(37f * cursorDensity, 36f * cursorDensity)
                                    lineTo(61f * cursorDensity, 36f * cursorDensity)
                                    close()
                                }
                                override fun onDraw(canvas: Canvas) {
                                    super.onDraw(canvas)
                                    canvas.save()
                                    canvas.scale(OKRU_CURSOR_SCALE, OKRU_CURSOR_SCALE)
                                    canvas.drawPath(arrow, outline)
                                    canvas.drawPath(arrow, fill)
                                    canvas.restore()
                                }
                            }.apply {
                                isClickable = false
                                isFocusable = false
                                visibility = View.GONE
                                elevation = 100f * cursorDensity
                            }
                            root.addView(
                                cursorView,
                                FrameLayout.LayoutParams((32f * cursorDensity).toInt(), (38f * cursorDensity).toInt()),
                            )
                            pointerViewHolder[0] = cursorView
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
            }
            else -> androidx.tv.material3.Text("Tipo de player não suportado.", color = Color.White, modifier = Modifier.align(Alignment.Center))
        }
        if (pageLoading && effectivePlaybackType == "iframe" && !isBilibili && webError.isBlank()) {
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
            val memoryLabel = if (availableMemoryMb >= 0L) "RAM livre ${availableMemoryMb}MB" else "RAM —"
            val diagnosticLine = if (effectivePlaybackType in setOf("mp4", "file", "hls", "dash")) {
                val bufferedSeconds = ((nativeBuffered - nativePosition).coerceAtLeast(0L) / 1000L)
                "NET ${formatBitrate(nativeBandwidthBps)} · BUF ${bufferedSeconds}s · DEC ${nativeDecoder} · RES ${nativeResolution} · DROP ${nativeDroppedFrames} · REBUFFER ${nativeBufferingCount}/${nativeBufferingTotalMs / 1000L}s · $memoryLabel"
            } else {
                "WEBVIEW ${host.ifBlank { "provedor" }} · ${if (webRendererGone) "RENDERER ENCERRADO" else if (pageLoading) "CARREGANDO" else "RENDERER ATIVO"} · $memoryLabel · ${webError.take(80)}"
            }
            Column(
                modifier = Modifier.align(Alignment.TopStart).padding(18.dp)
                    .fillMaxWidth(0.86f)
                    .background(Color(0xE6080812), RoundedCornerShape(10.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                androidx.tv.material3.Text(
                    (if (okRuNativePlayback) "OK.RU NATIVO · ${okRuResolvedQuality} · " else if (jojoControlsEnabled) "PLAYER JOJO · " else "JOJO WATCH · ") + grant.title,
                    color = Color.White,
                    fontSize = 13.sp,
                )
                androidx.tv.material3.Text(
                    diagnosticLine,
                    color = Color(0xFFFFE082),
                    fontSize = 10.sp,
                    maxLines = 2,
                )
            }
        }
        if (!jojoControlsEnabled) {
            androidx.tv.material3.Button(
                modifier = Modifier.align(Alignment.TopEnd).padding(18.dp).focusRequester(playerModeFocusRequester),
                onClick = {
                    jojoControlsEnabled = true
                    overlaysVisible = true
                    if (effectivePlaybackType == "iframe") setWebNavMode(true)
                },
            ) {
                androidx.tv.material3.Text("ATIVAR CONTROLES JOJO")
            }
        } else if (effectivePlaybackType == "iframe") {
            Column(
                modifier = Modifier.align(Alignment.TopEnd).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                androidx.tv.material3.Button(onClick = { setWebNavMode(!webNavMode) }) {
                    androidx.tv.material3.Text(if (webNavMode) "SAIR DOS CONTROLES" else "ATIVAR NAVEGAÇÃO")
                }
                androidx.tv.material3.Button(onClick = onFinished) {
                    androidx.tv.material3.Text("ENCERRAR E AVALIAR")
                }
            }
        }
        if (transportBarVisible) {
            transportInfo?.let { info ->
                Column(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth(0.82f).padding(bottom = 34.dp)
                        .background(Color(0xE6080812), RoundedCornerShape(16.dp)).padding(horizontal = 24.dp, vertical = 14.dp),
                    verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.tv.material3.Text(info.label.ifBlank { if (info.paused) "⏸ Pausado" else "▶ Reproduzindo" }, color = Color.White, fontSize = 20.sp, modifier = Modifier.weight(1f))
                        androidx.tv.material3.Text(
                            formatClock(info.position) + if (info.duration > 0) " / " + formatClock(info.duration) else " · ao vivo",
                            color = Color(0xFFB8B3D1), fontSize = 16.sp,
                        )
                    }
                    Box(Modifier.fillMaxWidth().height(8.dp).background(Color(0x33FFFFFF), RoundedCornerShape(4.dp))) {
                        if (info.duration > 0) {
                            Box(
                                Modifier.fillMaxWidth((info.position.toFloat() / info.duration).coerceIn(0.01f, 1f)).fillMaxHeight()
                                    .background(Color(0xFFE72ABF), RoundedCornerShape(4.dp))
                            )
                        }
                    }
                    androidx.tv.material3.Text(
                        if (isOkRu || isBilibili) {
                            "AZUL = NAVEGAÇÃO · SETAS escolhem controles · OK confirma · VOLTAR sai"
                        } else {
                            "← voltar · OK pausa/continua · → avançar (segure para acelerar) · CH± = 5 min"
                        },
                        color = Color(0xFF9A95B8), fontSize = 12.sp,
                    )
                }
            }
        }
        if (transportToast.second.isNotBlank()) {
            androidx.tv.material3.Text(
                transportToast.second,
                color = Color.White,
                fontSize = if (transportToast.second.startsWith("diag ")) 11.sp else 14.sp,
                maxLines = if (transportToast.second.startsWith("diag ")) 4 else 2,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth(0.68f).padding(top = 56.dp)
                    .background(Color(0xE6080812), RoundedCornerShape(12.dp)).padding(horizontal = 14.dp, vertical = 9.dp),
            )
        }
        if (hintVisible || pointerMode || bilibiliNavMode || okRuNavMode || webNavMode) {
            androidx.tv.material3.Text(
                when {
                    webNavMode && isOkRu -> "NAVEGAÇÃO OK.RU · SETAS escolhem controles/qualidade · OK confirma · AZUL fecha"
                    webNavMode && isBilibili -> "NAVEGAÇÃO BILIBILI · SETAS escolhem controles · OK confirma · AZUL fecha"
                    webNavMode -> "NAVEGAÇÃO ATIVA · SETAS escolhem controles · OK confirma · AZUL fecha"
                    pointerMode && isBilibili -> "NAVEGAÇÃO BILIBILI · SETAS escolhem controles · OK confirma · AZUL desliga"
                    pointerMode && isOkRu -> "NAVEGAÇÃO OK.RU · SETAS escolhem qualidade/controles · OK confirma · AZUL desliga"
                    pointerMode -> if (autoplayNeedsClick) "AUTOPLAY PRECISA DE UM CLIQUE · MOUSE ATIVO · SETAS ATÉ PLAY · OK CLICA" else "NAVEGAÇÃO ATIVA · SETAS escolhem controles · OK confirma · AZUL desliga"
                    bilibiliNavMode -> "BILIBILI · ↑/↓ troca controle · ←/→ busca na barra · OK ativa · AZUL fecha"
                    isBilibili -> "BILIBILI · ←/→ busca 10s · OK pausa/continua · AZUL navega pelos controles"
                    okRuNavMode -> "OK.RU · ↑ ↓ ← → navegam · OK seleciona · VOLTAR ou AZUL sai"
                    overlaysVisible && isOkRu -> "OK.RU · AZUL ativa navegação · setas escolhem qualidade/controles · OK confirma"
                    overlaysVisible -> "Se o provedor bloquear autoplay: OK inicia · AZUL navega pelos controles"
                    else -> if (isOkRu) "OK.RU · AZUL ativa navegação para acessar ⚙ Qualidade" else "Tela limpa · AZUL ativa navegação por controles · OK confirma"
                },
                color = Color.White,
                fontSize = 14.sp,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 28.dp)
                    .background(Color(0xCC080812), RoundedCornerShape(10.dp)).padding(horizontal = 16.dp, vertical = 9.dp),
            )
        }
    }
}
