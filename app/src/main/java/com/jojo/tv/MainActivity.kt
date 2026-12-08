package com.jojo.tv

import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.jojo.tv.ui.JojoTvApp
import com.jojo.tv.ui.PlayerCursorKeys
import com.jojo.tv.ui.PlayerOverlayKeys
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        window.statusBarColor = android.graphics.Color.rgb(8, 8, 18)
        window.navigationBarColor = android.graphics.Color.rgb(8, 8, 18)
        // Configure the app-wide image loader before Compose requests any catalogue artwork.
        // Coil 3 has no network fetcher unless the OkHttp module is registered.
        SingletonImageLoader.setSafe { context ->
            ImageLoader.Builder(context)
                .components { add(OkHttpNetworkFetcherFactory()) }
                // Catálogo com muitas capas: memória reduz decodificações repetidas e disco
                // evita baixar novamente pôsteres ao trocar de aba ou reiniciar o aplicativo.
                .memoryCache {
                    MemoryCache.Builder()
                        .maxSizePercent(context, 0.20)
                        .build()
                }
                .diskCache {
                    DiskCache.Builder()
                        .directory(context.cacheDir.resolve("jojo-tv-cover-cache"))
                        .maxSizePercent(0.04)
                        .build()
                }
                .crossfade(true)
                .build()
        }
        setContent {
            Box(Modifier.fillMaxSize().background(Color(0xFF080812))) {
                JojoTvApp()
            }
        }
    }

    // A Activity vê a tecla antes de qualquer view, então MENU/INFO/AMARELO funcionam mesmo com o foco
    // dentro da WebView ou do PlayerView. Só age enquanto há um player aberto; ignora tecla segurada (repeatCount > 0).
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val cursor = PlayerCursorKeys.onKey
        if (cursor != null && cursor(event)) return true
        val toggle = PlayerOverlayKeys.onToggle
        if (toggle != null && event.keyCode in PlayerOverlayKeys.keyCodes) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) toggle()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
}

