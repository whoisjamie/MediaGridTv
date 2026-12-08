import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Environment wiring, resolved in order:
//   1. -P Gradle property:  ./gradlew assembleAndroidTvDebug -PmediagridApiBaseUrl=https://...
//   2. apps/tv-android/mediagrid.properties (gitignored; see mediagrid.properties.example) —
//      this is what makes plain Android Studio Run builds target the real server
//   3. built-in default
val mediagridProperties = Properties().apply {
    val file = rootProject.file("mediagrid.properties")
    if (file.exists()) {
        file.inputStream().use { load(it) }
    }
}

fun mediagridConfig(name: String, default: String): String =
    providers.gradleProperty(name).orNull
        ?: mediagridProperties.getProperty(name)
        ?: default

val mediagridApiBaseUrl: String = mediagridConfig("mediagridApiBaseUrl", "http://10.0.2.2:3001")
val mediagridDeviceBootstrapSecret: String = mediagridConfig("mediagridDeviceBootstrapSecret", "")
val mediagridDefaultUiLanguage: String = mediagridConfig("mediagridDefaultUiLanguage", "uz")

android {
    namespace = "uz.mediagrid.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "uz.mediagrid.tv"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"

        buildConfigField("String", "DEFAULT_API_BASE_URL", "\"$mediagridApiBaseUrl\"")
        buildConfigField("String", "DEVICE_BOOTSTRAP_SECRET", "\"$mediagridDeviceBootstrapSecret\"")
        buildConfigField("String", "DEFAULT_UI_LANGUAGE", "\"$mediagridDefaultUiLanguage\"")
    }

    flavorDimensions += "platform"
    productFlavors {
        create("androidTv") {
            dimension = "platform"
            applicationIdSuffix = ".androidtv"
            buildConfigField("String", "PLATFORM_NAME", "\"ANDROID_TV\"")
        }
        create("fireTv") {
            dimension = "platform"
            applicationIdSuffix = ".firetv"
            buildConfigField("String", "PLATFORM_NAME", "\"FIRE_TV\"")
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
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // AndroidX
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.datastore.preferences)

    // Compose
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.navigation)

    // Ktor
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.okhttp)
    implementation(libs.ktor.client.content.negotiation)
    implementation(libs.ktor.serialization.json)
    implementation(libs.ktor.client.websockets)
    implementation(libs.ktor.client.logging)

    // Koin
    implementation(libs.koin.core)
    implementation(libs.koin.android)
    implementation(libs.koin.androidx.compose)

    // Media3
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.exoplayer.hls)
    implementation(libs.media3.ui)
    implementation(libs.media3.session)

    // Coil
    implementation(libs.coil.compose)

    // Kotlinx
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
}
