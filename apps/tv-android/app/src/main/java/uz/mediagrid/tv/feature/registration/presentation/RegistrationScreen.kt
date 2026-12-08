package uz.mediagrid.tv.feature.registration.presentation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import uz.mediagrid.tv.core.i18n.LocalTvStrings
import uz.mediagrid.tv.core.i18n.messageFor
import uz.mediagrid.tv.core.ui.components.BrandBlock
import uz.mediagrid.tv.core.ui.components.Eyebrow
import uz.mediagrid.tv.core.ui.components.LanguageChips
import uz.mediagrid.tv.core.ui.components.TvPrimaryButton
import uz.mediagrid.tv.core.ui.components.mediaGridBackdrop
import uz.mediagrid.tv.core.ui.theme.MediaGridColors
import uz.mediagrid.tv.feature.registration.domain.model.RegistrationStatus

private enum class RegistrationStage { IDLE, LOADING, PENDING, ERROR }

@Composable
private fun FocusOnEnter(focusRequester: FocusRequester) {
    LaunchedEffect(Unit) {
        runCatching { focusRequester.requestFocus() }
    }
}

@Composable
fun RegistrationScreen(
    viewModel: RegistrationViewModel,
    onRegistered: () -> Unit,
) {
    val state by viewModel.state.collectAsState()
    val strings = LocalTvStrings.current
    val focusRequester = remember { FocusRequester() }
    val visible = remember { mutableStateOf(false) }

    LaunchedEffect(state.isRegistered) {
        if (state.isRegistered) {
            onRegistered()
        }
    }

    LaunchedEffect(Unit) {
        visible.value = true
    }

    val stage = when {
        state.isLoading -> RegistrationStage.LOADING
        state.status == RegistrationStatus.PENDING_ENROLLMENT -> RegistrationStage.PENDING
        state.error != null -> RegistrationStage.ERROR
        else -> RegistrationStage.IDLE
    }

    // Focus is requested from inside each crossfaded branch (see FocusOnEnter) so it
    // always runs after the button's FocusRequester node is attached, even on a slow
    // cold start — a fixed delay here raced first-frame composition and lost.

    Box(
        modifier = Modifier
            .fillMaxSize()
            .mediaGridBackdrop(),
    ) {
        LanguageChips(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 28.dp, end = 40.dp),
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 64.dp, vertical = 32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            AnimatedVisibility(
                visible = visible.value,
                enter = fadeIn(tween(600)) + slideInVertically(tween(600)) { it / 12 },
            ) {
                BrandBlock(logoSize = 72.dp)
            }

            Spacer(modifier = Modifier.height(40.dp))

            Crossfade(
                targetState = stage,
                animationSpec = tween(durationMillis = 320),
                label = "registrationStage",
            ) { current ->
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    when (current) {
                        RegistrationStage.LOADING -> {
                            CircularProgressIndicator(
                                color = MediaGridColors.AccentBright,
                                trackColor = MediaGridColors.BorderSubtle,
                                strokeWidth = 4.dp,
                                modifier = Modifier.width(44.dp).height(44.dp),
                            )
                            Spacer(modifier = Modifier.height(22.dp))
                            Text(
                                text = strings.registeringLabel,
                                fontSize = 19.sp,
                                color = MediaGridColors.TextMid,
                            )
                        }

                        RegistrationStage.PENDING -> {
                            Eyebrow(
                                text = strings.pendingEyebrow,
                                color = MediaGridColors.Scheduled,
                            )
                            Spacer(modifier = Modifier.height(18.dp))
                            Text(
                                text = strings.pendingTitle,
                                fontSize = 21.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MediaGridColors.TextHi,
                                textAlign = TextAlign.Center,
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            Text(
                                text = strings.pendingHint,
                                fontSize = 17.sp,
                                color = MediaGridColors.TextLow,
                                textAlign = TextAlign.Center,
                            )
                            Spacer(modifier = Modifier.height(34.dp))
                            FocusOnEnter(focusRequester)
                            TvPrimaryButton(
                                text = strings.retryButton,
                                onClick = { viewModel.onEvent(RegistrationEvent.RetryClicked) },
                                modifier = Modifier.focusRequester(focusRequester),
                            )
                        }

                        RegistrationStage.ERROR -> {
                            Eyebrow(
                                text = strings.failedEyebrow,
                                color = MediaGridColors.FailedSoft,
                            )
                            Spacer(modifier = Modifier.height(18.dp))
                            Text(
                                text = state.error?.let { strings.messageFor(it) }
                                    ?: strings.errorUnknown,
                                fontSize = 19.sp,
                                color = MediaGridColors.TextMid,
                                textAlign = TextAlign.Center,
                            )
                            Spacer(modifier = Modifier.height(34.dp))
                            FocusOnEnter(focusRequester)
                            TvPrimaryButton(
                                text = strings.retryButton,
                                onClick = { viewModel.onEvent(RegistrationEvent.RegisterClicked) },
                                modifier = Modifier.focusRequester(focusRequester),
                            )
                        }

                        RegistrationStage.IDLE -> {
                            Text(
                                text = strings.notRegisteredTitle,
                                fontSize = 21.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MediaGridColors.TextHi,
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            Text(
                                text = strings.notRegisteredHint,
                                fontSize = 17.sp,
                                color = MediaGridColors.TextLow,
                                textAlign = TextAlign.Center,
                            )
                            Spacer(modifier = Modifier.height(34.dp))
                            FocusOnEnter(focusRequester)
                            TvPrimaryButton(
                                text = strings.registerButton,
                                onClick = { viewModel.onEvent(RegistrationEvent.RegisterClicked) },
                                modifier = Modifier.focusRequester(focusRequester),
                            )
                        }
                    }
                }
            }
        }
    }
}
