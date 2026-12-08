package uz.mediagrid.tv.core.navigation

import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import uz.mediagrid.tv.feature.command.data.DeviceCommandAgent
import uz.mediagrid.tv.feature.home.presentation.HomeScreen
import uz.mediagrid.tv.feature.home.presentation.HomeViewModel
import uz.mediagrid.tv.feature.playback.presentation.PlayerScreen
import uz.mediagrid.tv.feature.playback.presentation.PlayerViewModel
import uz.mediagrid.tv.feature.registration.presentation.RegistrationScreen
import uz.mediagrid.tv.feature.registration.presentation.RegistrationViewModel

// A quiet fade + soft scale rather than a slide: the app only ever moves
// between full-screen destinations (never siblings in a row), so there is no
// "direction" for a slide to imply, and a slide would fight the D-pad focus
// restore that each screen already does on entry.
private const val TRANSITION_ENTER_MS = 220
private const val TRANSITION_EXIT_MS = 160
private const val TRANSITION_INITIAL_SCALE = 0.96f

object Routes {
    const val REGISTRATION = "registration"
    const val HOME = "home"
    const val PLAYER = "player"
}

@Composable
fun AppNavHost(
    navController: NavHostController,
    isRegistered: Boolean,
    startDestination: String,
) {
    // PLAY_VIDEO / STOP commands drive the player from anywhere in the app.
    val commandAgent: DeviceCommandAgent = koinInject()
    LaunchedEffect(navController) {
        commandAgent.activePlayback.collect { playback ->
            val onPlayer = navController.currentDestination?.route == Routes.PLAYER
            if (playback != null && !onPlayer) {
                navController.navigate(Routes.PLAYER) { launchSingleTop = true }
            } else if (playback == null && onPlayer) {
                navController.popBackStack()
            }
        }
    }

    NavHost(
        navController = navController,
        startDestination = startDestination,
        enterTransition = {
            fadeIn(tween(TRANSITION_ENTER_MS)) +
                scaleIn(initialScale = TRANSITION_INITIAL_SCALE, animationSpec = tween(TRANSITION_ENTER_MS))
        },
        exitTransition = { fadeOut(tween(TRANSITION_EXIT_MS)) },
        popEnterTransition = {
            fadeIn(tween(TRANSITION_ENTER_MS)) +
                scaleIn(initialScale = TRANSITION_INITIAL_SCALE, animationSpec = tween(TRANSITION_ENTER_MS))
        },
        popExitTransition = {
            fadeOut(tween(TRANSITION_EXIT_MS)) +
                scaleOut(targetScale = TRANSITION_INITIAL_SCALE, animationSpec = tween(TRANSITION_EXIT_MS))
        },
    ) {
        composable(Routes.REGISTRATION) {
            val viewModel: RegistrationViewModel = koinViewModel()
            RegistrationScreen(
                viewModel = viewModel,
                onRegistered = {
                    navController.navigate(Routes.HOME) {
                        popUpTo(Routes.REGISTRATION) { inclusive = true }
                    }
                }
            )
        }

        composable(Routes.HOME) {
            val viewModel: HomeViewModel = koinViewModel()
            HomeScreen(
                viewModel = viewModel,
                onLoggedOut = {
                    navController.navigate(Routes.REGISTRATION) {
                        popUpTo(Routes.HOME) { inclusive = true }
                    }
                }
            )
        }

        composable(Routes.PLAYER) {
            val viewModel: PlayerViewModel = koinViewModel()
            PlayerScreen(viewModel = viewModel)
        }
    }
}
