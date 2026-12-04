package com.jojo.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.jojo.tv.ui.JojoTvApp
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
}
