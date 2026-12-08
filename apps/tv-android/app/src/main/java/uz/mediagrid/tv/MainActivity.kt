package uz.mediagrid.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.navigation.compose.rememberNavController
import kotlinx.coroutines.launch
import org.koin.compose.koinInject
import uz.mediagrid.tv.core.datastore.DeviceDataStore
import uz.mediagrid.tv.core.i18n.AppLanguage
import uz.mediagrid.tv.core.i18n.LocalAppLanguage
import uz.mediagrid.tv.core.i18n.LocalOnLanguageChange
import uz.mediagrid.tv.core.i18n.LocalTvStrings
import uz.mediagrid.tv.core.i18n.stringsFor
import uz.mediagrid.tv.core.navigation.AppNavHost
import uz.mediagrid.tv.core.navigation.Routes
import uz.mediagrid.tv.core.ui.theme.MediaGridTvTheme
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        super.onCreate(savedInstanceState)

        // Polled by the splash-screen library itself (not Compose), so a plain
        // var captured in the lambda is enough — no recomposition is involved.
        var keepSplashOnScreen = true
        splashScreen.setKeepOnScreenCondition { keepSplashOnScreen }

        // Fade instead of the default icon zoom-out, so the hand-off into the
        // app's own dark backdrop feels like one continuous surface.
        splashScreen.setOnExitAnimationListener { splashScreenView ->
            splashScreenView.view.animate()
                .alpha(0f)
                .setDuration(220L)
                .withEndAction { splashScreenView.remove() }
                .start()
        }

        setContent {
            MediaGridTvTheme {
                MediaGridLanguageProvider {
                    MediaGridAppContent(onReady = { keepSplashOnScreen = false })
                }
            }
        }
    }
}

@Composable
fun MediaGridLanguageProvider(content: @Composable () -> Unit) {
    val dataStore: DeviceDataStore = koinInject()
    val scope = rememberCoroutineScope()
    val storedCode by dataStore.languageCodeFlow.collectAsState(initial = null)
    val buildDefault = AppLanguage.fromCode(BuildConfig.DEFAULT_UI_LANGUAGE) ?: AppLanguage.EN
    val language = AppLanguage.fromCode(storedCode) ?: AppLanguage.systemDefault(buildDefault)

    CompositionLocalProvider(
        LocalAppLanguage provides language,
        LocalTvStrings provides stringsFor(language),
        LocalOnLanguageChange provides { next: AppLanguage ->
            scope.launch { dataStore.saveLanguageCode(next.code) }
        },
    ) {
        content()
    }
}

@Composable
fun MediaGridAppContent(onReady: () -> Unit) {
    // Null means "still checking" — the native splash screen stays on top for
    // that whole window, so there is nothing to render (and no spinner flash)
    // until this resolves to a real destination.
    var isRegistered by remember { mutableStateOf<Boolean?>(null) }

    val credentialRepository: DeviceCredentialRepository = koinInject()

    LaunchedEffect(Unit) {
        val credentials = credentialRepository.getStoredCredentials()
        isRegistered = credentials != null
        onReady()
    }

    val registered = isRegistered
    if (registered != null) {
        val navController = rememberNavController()
        val startDestination = if (registered) Routes.HOME else Routes.REGISTRATION

        AppNavHost(
            navController = navController,
            isRegistered = registered,
            startDestination = startDestination,
        )
    }
}
