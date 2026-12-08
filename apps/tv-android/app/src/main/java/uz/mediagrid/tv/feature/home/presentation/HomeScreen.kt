package uz.mediagrid.tv.feature.home.presentation

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import uz.mediagrid.tv.core.i18n.LocalAppLanguage
import uz.mediagrid.tv.core.i18n.LocalTvStrings
import uz.mediagrid.tv.core.i18n.messageFor
import uz.mediagrid.tv.core.ui.components.Eyebrow
import uz.mediagrid.tv.core.ui.components.GridLogo
import uz.mediagrid.tv.core.ui.components.LanguageChips
import uz.mediagrid.tv.core.ui.components.PulsingDot
import uz.mediagrid.tv.core.ui.components.TvConfirmDialog
import uz.mediagrid.tv.core.ui.components.TvPrimaryButton
import uz.mediagrid.tv.core.ui.components.mediaGridBackdrop
import uz.mediagrid.tv.core.ui.theme.MediaGridColors
import uz.mediagrid.tv.feature.command.data.AgentConnectionState
import uz.mediagrid.tv.feature.home.domain.model.CatalogVideo

/** How often the visible home screen silently re-checks the catalog. */
private const val AUTO_REFRESH_INTERVAL_MS = 60_000L

@Composable
fun HomeScreen(
    viewModel: HomeViewModel,
    onLoggedOut: () -> Unit,
) {
    val state by viewModel.state.collectAsState()
    val strings = LocalTvStrings.current
    val focusRequester = remember { FocusRequester() }
    val unregisterFocus = remember { FocusRequester() }
    var showUnregisterDialog by remember { mutableStateOf(false) }

    LaunchedEffect(state.isLoggedOut) {
        if (state.isLoggedOut) {
            onLoggedOut()
        }
    }

    // Re-fires on every entry into composition — initial load and every return
    // from the player — so freshly published videos appear without a manual
    // refresh. The ViewModel skips it while the initial load is in flight.
    LaunchedEffect(Unit) {
        viewModel.onEvent(HomeEvent.ScreenResumed)
    }

    // Silently re-fetches the catalog while the screen is visible so newly
    // published videos appear on their own. Cancelled when the screen leaves
    // composition (player, registration) and suspended while the activity is
    // stopped, so nothing polls during playback or in the background.
    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(AUTO_REFRESH_INTERVAL_MS)
                viewModel.onEvent(HomeEvent.AutoRefreshTick)
            }
        }
    }

    // Keyed on emptiness, not the list itself: a background refresh that
    // changes the catalog must not steal D-pad focus from wherever the viewer
    // is browsing. Grid items are keyed by id, so the focused card survives.
    LaunchedEffect(state.isLoading, state.error, state.videos.isEmpty()) {
        if (!state.isLoading && !showUnregisterDialog) {
            // Runs after the recomposition that attaches the focus target for
            // the new state: the last-played (or first) video card, or the
            // retry/refresh button.
            runCatching { focusRequester.requestFocus() }
        }
    }

    // The card that regains focus when the viewer comes back from the player.
    val focusTargetId = state.lastPlayedVideoId
        ?.takeIf { id -> state.videos.any { it.id == id } }
        ?: state.videos.firstOrNull()?.id

    LazyVerticalGrid(
        columns = GridCells.Fixed(4),
        modifier = Modifier
            .fillMaxSize()
            .mediaGridBackdrop(),
        contentPadding = PaddingValues(horizontal = 64.dp, vertical = 32.dp),
        horizontalArrangement = Arrangement.spacedBy(22.dp),
        verticalArrangement = Arrangement.spacedBy(22.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            BrandRow(connectionState = state.connectionState)
        }

        when {
            state.isLoading -> {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(360.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        CircularProgressIndicator(
                            color = MediaGridColors.AccentBright,
                            trackColor = MediaGridColors.BorderSubtle,
                            strokeWidth = 4.dp,
                        )
                    }
                }
            }

            state.error != null -> {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Column {
                        SurfaceCard {
                            Eyebrow(
                                text = strings.connectionProblemEyebrow,
                                color = MediaGridColors.FailedSoft,
                            )
                            Spacer(modifier = Modifier.height(14.dp))
                            Text(
                                text = state.error?.let { strings.messageFor(it) }
                                    ?: strings.errorUnknown,
                                fontSize = 18.sp,
                                color = MediaGridColors.TextMid,
                            )
                        }
                        Spacer(modifier = Modifier.height(26.dp))
                        TvPrimaryButton(
                            text = strings.retryButton,
                            onClick = { viewModel.onEvent(HomeEvent.RefreshClicked) },
                            modifier = Modifier.focusRequester(focusRequester),
                        )
                    }
                }
            }

            else -> {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Eyebrow(text = strings.libraryEyebrow)
                }

                when {
                    // A populated grid always wins: a background refresh that
                    // fails must not replace visible content with an error.
                    state.videos.isNotEmpty() -> {
                        items(state.videos, key = { it.id }) { video ->
                            val language = LocalAppLanguage.current
                            VideoCard(
                                video = video,
                                onClick = {
                                    viewModel.onEvent(
                                        HomeEvent.VideoClicked(video, video.titleFor(language)),
                                    )
                                },
                                modifier = if (video.id == focusTargetId) {
                                    Modifier.focusRequester(focusRequester)
                                } else {
                                    Modifier
                                },
                            )
                        }
                    }

                    state.isCatalogLoading -> {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(200.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                CircularProgressIndicator(
                                    color = MediaGridColors.AccentBright,
                                    trackColor = MediaGridColors.BorderSubtle,
                                    strokeWidth = 3.dp,
                                )
                            }
                        }
                    }

                    state.catalogError != null -> {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            SurfaceCard {
                                Text(
                                    text = strings.messageFor(state.catalogError!!),
                                    fontSize = 16.sp,
                                    color = MediaGridColors.FailedSoft,
                                )
                            }
                        }
                    }

                    else -> {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            SurfaceCard {
                                Text(
                                    text = strings.libraryEmpty,
                                    fontSize = 18.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MediaGridColors.TextHi,
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = strings.libraryEmptyHint,
                                    fontSize = 15.sp,
                                    color = MediaGridColors.TextLow,
                                )
                            }
                        }
                    }
                }

                item(span = { GridItemSpan(maxLineSpan) }) {
                    DevicePanel(
                        state = state,
                        onRefresh = { viewModel.onEvent(HomeEvent.RefreshClicked) },
                        onUnregister = { showUnregisterDialog = true },
                        refreshFocusRequester = if (state.videos.isEmpty()) focusRequester else null,
                        unregisterFocusRequester = unregisterFocus,
                    )
                }
            }
        }
    }

    if (showUnregisterDialog) {
        TvConfirmDialog(
            title = strings.unregisterConfirmTitle,
            message = strings.unregisterConfirmBody,
            confirmText = strings.unregisterButton,
            cancelText = strings.cancelButton,
            onConfirm = {
                showUnregisterDialog = false
                viewModel.onEvent(HomeEvent.LogoutClicked)
            },
            onDismiss = {
                showUnregisterDialog = false
                runCatching { unregisterFocus.requestFocus() }
            },
        )
    }
}

@Composable
private fun BrandRow(connectionState: AgentConnectionState) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            GridLogo(size = 40.dp)
            Spacer(modifier = Modifier.width(16.dp))
            Column {
                Text(
                    text = "MediaGrid",
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold,
                    color = MediaGridColors.TextHi,
                )
                Text(
                    text = "TELEVISION",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                    letterSpacing = 4.sp,
                    color = MediaGridColors.TextLow,
                )
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            ConnectionPill(connectionState)
            LanguageChips()
        }
    }
}

@Composable
private fun ConnectionPill(connectionState: AgentConnectionState) {
    val strings = LocalTvStrings.current
    val (color, label) = when (connectionState) {
        AgentConnectionState.CONNECTED -> MediaGridColors.Online to strings.connectionConnected
        AgentConnectionState.CONNECTING -> MediaGridColors.Warning to strings.connectionConnecting
        else -> MediaGridColors.Failed to strings.connectionOffline
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(MediaGridColors.BgInset)
            .border(1.dp, MediaGridColors.BorderSubtle, RoundedCornerShape(50))
            .padding(horizontal = 14.dp, vertical = 7.dp),
    ) {
        PulsingDot(color = color, size = 8.dp)
        Spacer(modifier = Modifier.width(8.dp))
        Text(
            text = label,
            fontSize = 13.sp,
            fontFamily = FontFamily.Monospace,
            color = MediaGridColors.TextMid,
        )
    }
}

/**
 * Compact device panel at the end of the grid: rarely used admin actions
 * (refresh, unregister) live below the content instead of above it.
 */
@Composable
private fun DevicePanel(
    state: HomeUiState,
    onRefresh: () -> Unit,
    onUnregister: () -> Unit,
    refreshFocusRequester: FocusRequester?,
    unregisterFocusRequester: FocusRequester,
) {
    val strings = LocalTvStrings.current
    val config = state.deviceConfig

    SurfaceCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Eyebrow(text = strings.deviceStatusEyebrow, color = MediaGridColors.TextLow)
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = config?.status ?: strings.noDeviceInfo,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MediaGridColors.TextHi,
                )
                if (config != null) {
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "${config.platform}  ·  ${config.deviceId.take(8)}…",
                        fontSize = 13.sp,
                        fontFamily = FontFamily.Monospace,
                        color = MediaGridColors.TextLow,
                    )
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                TvPrimaryButton(
                    text = strings.refreshButton,
                    onClick = onRefresh,
                    modifier = refreshFocusRequester?.let { Modifier.focusRequester(it) }
                        ?: Modifier,
                    compact = true,
                )
                TvPrimaryButton(
                    text = strings.unregisterButton,
                    onClick = onUnregister,
                    danger = true,
                    compact = true,
                    modifier = Modifier.focusRequester(unregisterFocusRequester),
                )
            }
        }
    }
}

@Composable
private fun VideoCard(
    video: CatalogVideo,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val language = LocalAppLanguage.current
    val interactionSource = remember { MutableInteractionSource() }
    val isFocused by interactionSource.collectIsFocusedAsState()
    val scale by animateFloatAsState(
        targetValue = if (isFocused) 1.05f else 1f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "cardFocusScale",
    )
    val borderColor by animateColorAsState(
        targetValue = if (isFocused) {
            MediaGridColors.AccentBright
        } else {
            MediaGridColors.BorderSubtle
        },
        animationSpec = tween(durationMillis = 160),
        label = "cardFocusBorder",
    )

    Column(
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clip(RoundedCornerShape(14.dp))
            .border(2.dp, borderColor, RoundedCornerShape(14.dp))
            .background(MediaGridColors.BgSurface.copy(alpha = 0.55f))
            .clickable(interactionSource = interactionSource, indication = null, onClick = onClick)
            .padding(10.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(8.dp))
                .background(MediaGridColors.BgInset),
            contentAlignment = Alignment.Center,
        ) {
            if (video.thumbnailUrl != null) {
                AsyncImage(
                    model = video.thumbnailUrl,
                    contentDescription = video.titleFor(language),
                    modifier = Modifier.fillMaxSize(),
                    contentScale = ContentScale.Crop,
                )
            } else {
                GridLogo(size = 34.dp)
            }

            video.durationMs?.let { durationMs ->
                Text(
                    text = formatDuration(durationMs),
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    color = MediaGridColors.TextHi,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(6.dp)
                        .background(Color(0xCC05070C), RoundedCornerShape(6.dp))
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        Text(
            text = video.titleFor(language),
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            color = MediaGridColors.TextHi,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun SurfaceCard(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, MediaGridColors.BorderSubtle, RoundedCornerShape(18.dp))
            .background(MediaGridColors.BgSurface.copy(alpha = 0.55f), RoundedCornerShape(18.dp))
            .padding(horizontal = 26.dp, vertical = 20.dp),
    ) {
        content()
    }
}

private fun formatDuration(durationMs: Long): String {
    val totalSeconds = durationMs / 1000
    val hours = totalSeconds / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60

    return if (hours > 0) {
        "%d:%02d:%02d".format(hours, minutes, seconds)
    } else {
        "%d:%02d".format(minutes, seconds)
    }
}
