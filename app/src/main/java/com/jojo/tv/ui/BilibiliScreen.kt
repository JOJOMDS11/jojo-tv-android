package com.jojo.tv.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceResponse
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.jojo.tv.data.BilibiliLinks
import kotlinx.coroutines.delay
import java.io.ByteArrayInputStream

/**
 * Layout de computador: o site mobile do Bilibili é feito para toque e esconde o player atrás de "abrir no app".
 * É só apresentação; não muda a região nem o que o Bilibili libera.
 */
private const val BILIBILI_TV_USER_AGENT =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

/** Redes de anúncio/rastreamento de terceiros: a requisição é descartada (a página segue funcionando sem elas). */
private fun isAdHost(host: String): Boolean {
    if (host.isBlank()) return false
    val blocked = listOf(
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google", "adnxs.com",
        "taboola.com", "outbrain.com", "criteo.", "pubmatic.com", "rubiconproject.com", "amazon-adsystem.com",
        "moatads.com", "adsrvr.org", "casalemedia.com", "mgid.com", "popads", "propellerads", "exoclick",
    )
    return blocked.any { host.contains(it) } || host.startsWith("ads.") || host.contains(".ads.") || host.startsWith("adserver")
}

/** Limpeza visual: esconde faixas de anúncio/“baixe o app” e clica em “Pular” quando aparece. Melhor esforço. */
private const val AD_CLEANUP_JS = """
(function () {
  if (window.__jojoAdClean) return;
  window.__jojoAdClean = true;
  var css = 'ins.adsbygoogle,[id^="google_ads"],[class*="adsbygoogle"],[class*="ad-banner"],[class*="adBanner"],[class*="ad_banner"],' +
    '[class*="ad-slot"],[class*="adslot"],[class*="advert"],[id*="advert"],[class*="sponsor"],[class*="app-download"],' +
    '[class*="download-app"],[class*="open-app"],[class*="openApp"],[class*="app-banner"],[class*="appBanner"],' +
    'iframe[src*="doubleclick"],iframe[src*="googlesyndication"]{display:none!important}';
  var st = document.createElement('style');
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);
  var skip = /^(skip|skip ad|skip ads|pular|pular anuncio|pular anúncio)$/i;
  setInterval(function () {
    try {
      var nodes = document.querySelectorAll('[class*="skip"],[class*="Skip"],[id*="skip"]');
      for (var i = 0; i < nodes.length; i++) {
        var t = (nodes[i].textContent || '').trim();
        if (t.length < 24 && skip.test(t) && nodes[i].offsetParent !== null) nodes[i].click();
      }
    } catch (e) {}
  }, 1500);
})();
"""

/**
 * Abre a PÁGINA do vídeo no Bilibili dentro do app, como um navegador. O app não extrai links de vídeo,
 * não mexe no player do site e não contorna bloqueio de região: se o Bilibili negar, a mensagem dele aparece.
 * Controle remoto: setas movem o foco entre os elementos da página, OK clica, VOLTAR sai (ou sai da tela cheia).
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun BilibiliScreen(url: String, title: String, onExit: () -> Unit) {
    var loading by remember(url) { mutableStateOf(true) }
    var errorMessage by remember(url) { mutableStateOf("") }
    var hintVisible by remember(url) { mutableStateOf(true) }
    var inFullscreen by remember(url) { mutableStateOf(false) }
    val webHolder = remember { arrayOfNulls<WebView>(1) }
    val rootHolder = remember { arrayOfNulls<FrameLayout>(1) }
    val customView = remember { arrayOfNulls<View>(1) }
    val customCallback = remember { arrayOfNulls<WebChromeClient.CustomViewCallback>(1) }

    fun hideCustomView() {
        val view = customView[0] ?: return
        (view.parent as? ViewGroup)?.removeView(view)
        customView[0] = null
        customCallback[0]?.onCustomViewHidden()
        customCallback[0] = null
        webHolder[0]?.visibility = View.VISIBLE
        webHolder[0]?.requestFocus()
        inFullscreen = false
    }

    // VOLTAR: primeiro sai da tela cheia do vídeo; depois fecha o Bilibili.
    BackHandler {
        if (customView[0] != null) hideCustomView() else onExit()
    }
    LaunchedEffect(url) {
        delay(9000)
        hintVisible = false
    }
    DisposableEffect(url) {
        onDispose {
            customCallback[0]?.onCustomViewHidden()
            webHolder[0]?.let {
                it.stopLoading()
                it.loadUrl("about:blank")
                it.destroy()
            }
            webHolder[0] = null
            rootHolder[0] = null
            customView[0] = null
            customCallback[0] = null
        }
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                val root = FrameLayout(ctx)
                root.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                rootHolder[0] = root
                val web = WebView(ctx)
                web.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                web.setBackgroundColor(android.graphics.Color.BLACK)
                web.isFocusable = true
                web.isFocusableInTouchMode = true
                web.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    allowFileAccess = false
                    allowContentAccess = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    javaScriptCanOpenWindowsAutomatically = false
                    setSupportMultipleWindows(false)
                    useWideViewPort = true
                    loadWithOverviewMode = true
                    userAgentString = BILIBILI_TV_USER_AGENT
                }
                // O player do Bilibili usa cookies de outros subdomínios dele para reproduzir.
                CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
                web.webViewClient = object : WebViewClient() {
                    override fun onPageStarted(view: WebView?, pageUrl: String?, favicon: Bitmap?) {
                        errorMessage = ""
                    }

                    override fun onPageFinished(view: WebView?, pageUrl: String?) {
                        view?.evaluateJavascript(AD_CLEANUP_JS, null)
                    }

                    override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                        val host = request?.url?.host?.lowercase().orEmpty()
                        return if (isAdHost(host)) WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                        else super.shouldInterceptRequest(view, request)
                    }

                    // true = bloqueia. A navegação principal só pode ficar no bilibili.tv (sem apps, intents ou outros sites).
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                        val target = request?.url ?: return true
                        return !(target.scheme == "https" && BilibiliLinks.isAllowedHost(target.host))
                    }

                    override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                        if (request?.isForMainFrame == true) {
                            errorMessage = "Não foi possível abrir o Bilibili. Verifique a internet da TV e tente de novo."
                        }
                    }
                }
                web.webChromeClient = object : WebChromeClient() {
                    override fun onProgressChanged(view: WebView?, newProgress: Int) {
                        loading = newProgress < 100
                    }

                    // Botão de tela cheia do player do site.
                    override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                        if (view == null) {
                            callback?.onCustomViewHidden()
                            return
                        }
                        customView[0] = view
                        customCallback[0] = callback
                        rootHolder[0]?.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                        webHolder[0]?.visibility = View.INVISIBLE
                        view.requestFocus()
                        inFullscreen = true
                    }

                    override fun onHideCustomView() {
                        hideCustomView()
                    }
                }
                webHolder[0] = web
                root.addView(web)
                web.loadUrl(url)
                web.post { web.requestFocus() }
                root
            },
        )
        if (loading && errorMessage.isBlank() && !inFullscreen) {
            androidx.tv.material3.Text(
                "Abrindo o Bilibili…",
                color = Color.White, fontSize = 18.sp,
                modifier = Modifier.align(Alignment.Center).background(Color(0xCC080812), RoundedCornerShape(12.dp)).padding(horizontal = 22.dp, vertical = 12.dp),
            )
        }
        if (errorMessage.isNotBlank()) {
            androidx.tv.material3.Text(
                errorMessage,
                color = Color.White, fontSize = 18.sp,
                modifier = Modifier.align(Alignment.Center).background(Color(0xE6080812), RoundedCornerShape(12.dp)).padding(horizontal = 26.dp, vertical = 16.dp),
            )
        }
        if (hintVisible && !inFullscreen) {
            androidx.tv.material3.Text(
                "Bilibili · $title\nSetas movem · OK clica · VOLTAR fecha",
                color = Color.White, fontSize = 13.sp,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 22.dp)
                    .background(Color(0xCC080812), RoundedCornerShape(10.dp)).padding(horizontal = 16.dp, vertical = 9.dp),
            )
        }
    }
}
