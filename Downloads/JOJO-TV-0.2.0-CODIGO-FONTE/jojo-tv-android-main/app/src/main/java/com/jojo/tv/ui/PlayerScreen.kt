package com.jojo.tv.ui

import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.jojo.tv.data.PlaybackGrant

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(grant: PlaybackGrant, onExit: () -> Unit) {
    BackHandler(onBack = onExit)
    val context = LocalContext.current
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
                        playWhenReady = true
                        prepare()
                    }
                }
                DisposableEffect(player) { onDispose { player.release() } }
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
                                webViewClient = object : WebViewClient() {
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
        androidx.tv.material3.Text(
            "JOJO WATCH · ${grant.title}",
            color = Color.White,
            modifier = Modifier.align(Alignment.TopStart).padding(18.dp).background(Color(0x99080812)).padding(horizontal = 14.dp, vertical = 8.dp),
        )
    }
}
