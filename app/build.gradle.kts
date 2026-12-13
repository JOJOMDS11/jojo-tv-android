plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    signingConfigs {
        create("release") {
            val storePath = System.getenv("JOJO_TV_KEYSTORE_PATH")?.trim()
            if (!storePath.isNullOrBlank()) {
                storeFile = file(storePath)
                storePassword = System.getenv("JOJO_TV_KEYSTORE_PASSWORD")?.trim()
                keyAlias = System.getenv("JOJO_TV_KEY_ALIAS")?.trim()
                keyPassword = System.getenv("JOJO_TV_KEY_PASSWORD")?.trim()
            }
        }
    }
    namespace = "com.jojo.tv"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.jojo.tv"
        minSdk = 23
        targetSdk = 36
        versionCode = providers.gradleProperty("appVersionCode").orElse("4").get().toInt()
        versionName = providers.gradleProperty("appVersionName").orElse("0.2.2").get()
        vectorDrawables { useSupportLibrary = true }
        buildConfigField("String", "PPV_API_BASE", "\"https://jojovendas.vercel.app\"")
        buildConfigField("String", "LIBRARY_BASE", "\"https://jojomds11.github.io/wrestling-chronology-feed\"")
        buildConfigField("String", "TV_CONNECT_BASE", "\"https://wrestling-collection.pwlover.workers.dev/tv/connect\"")
    }

    buildTypes {
        getByName("release") {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.06.01")
    implementation(composeBom)
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.runtime:runtime-saveable")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.tv:tv-material:1.0.0")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation("io.coil-kt.coil3:coil-compose:3.3.0")
    // Coil 3 separates network fetching into its own artifact. Without this, AsyncImage
    // composes correctly but remote HTTPS thumbnails have no HTTP fetcher.
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.3.0")

    // JOJO WATCH native playback foundation: MP4 + HLS + DASH.
    val media3 = "1.11.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-datasource-okhttp:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-exoplayer-dash:$media3")
    implementation("androidx.media3:media3-ui:$media3")

    testImplementation("junit:junit:4.13.2")
}
