package com.jojo.tv

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.jojo.tv.ui.JojoTvApp
import com.jojo.tv.ui.PlayerOverlayKeys
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = android.graphics.Color.rgb(8, 8, 18)
        window.navigationBarColor = android.graphics.Color.rgb(8, 8, 18)
        // Configure the app-wide image loader before Compose requests any catalogue artwork.
        // Coil 3 has no network fetcher unless the OkHttp module is registered.
        SingletonImageLoader.setSafe { context ->
            ImageLoader.Builder(context)
                .components { add(OkHttpNetworkFetcherFactory()) }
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
        val toggle = PlayerOverlayKeys.onToggle
        if (toggle != null && event.keyCode in PlayerOverlayKeys.keyCodes) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                if (event.keyCode == KeyEvent.KEYCODE_PROG_BLUE) PlayerOverlayKeys.onCursorToggle?.invoke()
                else toggle()
            }
            return true
        }
        val cursorKey = PlayerOverlayKeys.onCursorKey
        if (cursorKey != null && event.action == KeyEvent.ACTION_DOWN && cursorKey(event.keyCode)) return true
        return super.dispatchKeyEvent(event)
    }
}
