package uz.mediagrid.tv.feature.playback.presentation

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import uz.mediagrid.tv.core.i18n.LocalTvStrings
import uz.mediagrid.tv.core.i18n.messageFor
import uz.mediagrid.tv.core.ui.components.Eyebrow
import uz.mediagrid.tv.core.ui.components.TvPrimaryButton
import uz.mediagrid.tv.core.ui.theme.MediaGridColors

private const val SEEK_STEP_MS = 10_000L
private const val CONTROLS_HIDE_DELAY_MS = 4_500L
private const val BROADCAST_COUNTDOWN_SECONDS = 5

@Composable
fun PlayerScreen(viewModel: PlayerViewModel) {
    val state by viewModel.state.collectAsState()
    val strings = LocalTvStrings.current
    val context = LocalContext.current

    val player = remember {
        ExoPlayer.Builder(context).build().apply { playWhenReady = true }
    }

    var isPlaying by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var controlsVisible by remember { mutableStateOf(false) }
    // Bumped on every interaction so the auto-hide countdown restarts.
    var interactionTick by remember { mutableLongStateOf(0L) }
    var countdownRemaining by remember { mutableStateOf<Int?>(null) }

    val rootFocus = remember { FocusRequester() }
    val playPauseFocus = remember { FocusRequester() }

    fun showControls() {
        controlsVisible = true
        interactionTick = System.currentTimeMillis()
    }

    fun togglePlayPause() {
        if (player.isPlaying) player.pause() else player.play()
        showControls()
    }

    fun seekBy(deltaMs: Long) {
        val duration = player.duration.takeIf { it != C.TIME_UNSET } ?: Long.MAX_VALUE
        player.seekTo((player.currentPosition + deltaMs).coerceIn(0L, duration))
        showControls()
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                when (playbackState) {
                    Player.STATE_READY -> viewModel.onPlaybackStarted()
                    Player.STATE_ENDED -> viewModel.onVideoEnded(player.currentPosition)
                    else -> Unit
                }
            }

            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
            }

            override fun onPlayerError(error: PlaybackException) {
                viewModel.onPlaybackError(player.currentPosition)
            }
        }
        player.addListener(listener)

        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }

    LaunchedEffect(state.manifestUrl) {
        val manifestUrl = state.manifestUrl ?: return@LaunchedEffect

        if (state.isCountdownRequired) {
            for (remaining in BROADCAST_COUNTDOWN_SECONDS downTo 1) {
                countdownRemaining = remaining
                delay(1_000)
            }
            countdownRemaining = null
        }

        val mediaItem = MediaItem.Builder()
            .setUri(manifestUrl)
            .setMimeType(MimeTypes.APPLICATION_M3U8)
            .build()
        player.setMediaItem(mediaItem)
        player.prepare()
    }

    // Progress polling; 2 Hz is enough for a seconds-granularity bar.
    LaunchedEffect(player) {
        while (isActive) {
            positionMs = player.currentPosition.coerceAtLeast(0L)
            durationMs = player.duration.takeIf { it != C.TIME_UNSET }?.coerceAtLeast(0L) ?: 0L
            delay(500)
        }
    }

    // Auto-hide while playing; stay visible while paused.
    LaunchedEffect(controlsVisible, interactionTick, isPlaying) {
        if (controlsVisible && isPlaying) {
            delay(CONTROLS_HIDE_DELAY_MS)
            controlsVisible = false
        }
    }

    // Move focus with overlay visibility so D-pad input always lands somewhere useful.
    LaunchedEffect(controlsVisible) {
        runCatching {
            if (controlsVisible) playPauseFocus.requestFocus() else rootFocus.requestFocus()
        }
    }

    // BACK: first hides the controls, then dismisses playback (a broadcast
    // with allowDismiss=false keeps playing).
    BackHandler(enabled = controlsVisible || state.allowDismiss || state.error != null) {
        if (controlsVisible) {
            controlsVisible = false
        } else {
            viewModel.onExit(player.currentPosition)
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                // On the error screen the focused Exit button must receive D-pad input.
                if (state.error != null) return@onPreviewKeyEvent false

                // Hardware media keys always work, overlay shown or not.
                when (event.key) {
                    Key.MediaPlayPause -> {
                        togglePlayPause()
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaPlay -> {
                        player.play()
                        showControls()
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaPause -> {
                        player.pause()
                        showControls()
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaRewind -> {
                        seekBy(-SEEK_STEP_MS)
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaFastForward -> {
                        seekBy(SEEK_STEP_MS)
                        return@onPreviewKeyEvent true
                    }
                    else -> Unit
                }

                if (controlsVisible) {
                    // Let the focused button handle D-pad; just restart the timer.
                    interactionTick = System.currentTimeMillis()
                    return@onPreviewKeyEvent false
                }

                when (event.key) {
                    Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
                        togglePlayPause()
                        true
                    }
                    Key.DirectionLeft -> {
                        seekBy(-SEEK_STEP_MS)
                        true
                    }
                    Key.DirectionRight -> {
                        seekBy(SEEK_STEP_MS)
                        true
                    }
                    Key.DirectionUp, Key.DirectionDown -> {
                        showControls()
                        true
                    }
                    else -> false
                }
            }
            .focusRequester(rootFocus)
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        if (state.manifestUrl != null) {
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        this.player = player
                        useController = false
                        keepScreenOn = true
                        resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                        setBackgroundColor(android.graphics.Color.BLACK)
                    }
                },
                modifier = Modifier.fillMaxSize(),
            )
        }

        when {
            countdownRemaining != null -> {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Eyebrow(text = strings.newBroadcastEyebrow)
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(
                        text = countdownRemaining.toString(),
                        fontSize = 96.sp,
                        fontWeight = FontWeight.Bold,
                        color = MediaGridColors.AccentBright,
                    )
                }
            }

            state.isLoading -> {
                CircularProgressIndicator(
                    color = MediaGridColors.AccentBright,
                    trackColor = MediaGridColors.BorderSubtle,
                    strokeWidth = 4.dp,
                )
            }

            state.error != null -> {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Eyebrow(
                        text = strings.playbackFailedEyebrow,
                        color = MediaGridColors.FailedSoft,
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(
                        text = state.error?.let { strings.messageFor(it) } ?: strings.errorUnknown,
                        fontSize = 19.sp,
                        color = MediaGridColors.TextMid,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(modifier = Modifier.height(28.dp))
                    TvPrimaryButton(
                        text = strings.playerExit,
                        onClick = { viewModel.onExit(player.currentPosition) },
                        modifier = Modifier.focusRequester(playPauseFocus),
                    )
                }
                LaunchedEffect(state.error) {
                    runCatching { playPauseFocus.requestFocus() }
                }
            }

            else -> {
                PlayerControlsOverlay(
                    visible = controlsVisible,
                    title = state.title,
                    isPlaying = isPlaying,
                    positionMs = positionMs,
                    durationMs = durationMs,
                    allowDismiss = state.allowDismiss,
                    playPauseFocus = playPauseFocus,
                    onPlayPause = ::togglePlayPause,
                    onRewind = { seekBy(-SEEK_STEP_MS) },
                    onForward = { seekBy(SEEK_STEP_MS) },
                    onExit = { viewModel.onExit(player.currentPosition) },
                )
            }
        }
    }
}

@Composable
private fun BoxScope.PlayerControlsOverlay(
    visible: Boolean,
    title: String?,
    isPlaying: Boolean,
    positionMs: Long,
    durationMs: Long,
    allowDismiss: Boolean,
    playPauseFocus: FocusRequester,
    onPlayPause: () -> Unit,
    onRewind: () -> Unit,
    onForward: () -> Unit,
    onExit: () -> Unit,
) {
    val strings = LocalTvStrings.current

    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(tween(180)),
        exit = fadeOut(tween(240)),
        modifier = Modifier.align(Alignment.TopStart),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(Color.Black.copy(alpha = 0.75f), Color.Transparent),
                    ),
                )
                .padding(horizontal = 56.dp)
                .padding(top = 36.dp, bottom = 56.dp),
        ) {
            Column {
                Eyebrow(text = strings.nowPlayingEyebrow)
                if (title != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = title,
                        fontSize = 28.sp,
                        fontWeight = FontWeight.Bold,
                        color = MediaGridColors.TextHi,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }

    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(tween(180)),
        exit = fadeOut(tween(240)),
        modifier = Modifier.align(Alignment.BottomStart),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            Color.Transparent,
                            Color.Black.copy(alpha = 0.78f),
                            Color.Black.copy(alpha = 0.94f),
                        ),
                    ),
                )
                .padding(horizontal = 56.dp)
                .padding(top = 96.dp, bottom = 36.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                TimeLabel(formatTime(positionMs))
                TimeLabel(formatTime(durationMs))
            }

            Spacer(modifier = Modifier.height(10.dp))

            ProgressBar(positionMs = positionMs, durationMs = durationMs)

            Spacer(modifier = Modifier.height(26.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ControlButton(
                    contentDescription = strings.playerRewind,
                    onClick = onRewind,
                ) { focused ->
                    SeekLabel(text = "-10", focused = focused)
                }

                ControlButton(
                    contentDescription = if (isPlaying) strings.playerPause else strings.playerPlay,
                    onClick = onPlayPause,
                    size = 78.dp,
                    modifier = Modifier.focusRequester(playPauseFocus),
                ) { focused ->
                    PlayPauseIcon(isPlaying = isPlaying, focused = focused)
                }

                ControlButton(
                    contentDescription = strings.playerForward,
                    onClick = onForward,
                ) { focused ->
                    SeekLabel(text = "+10", focused = focused)
                }

                if (allowDismiss) {
                    ControlButton(
                        contentDescription = strings.playerExit,
                        onClick = onExit,
                    ) { focused ->
                        CloseIcon(focused = focused)
                    }
                }
            }
        }
    }
}

@Composable
private fun ControlButton(
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 64.dp,
    content: @Composable BoxScope.(focused: Boolean) -> Unit,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val isFocused by interactionSource.collectIsFocusedAsState()
    val scale by animateFloatAsState(
        targetValue = if (isFocused) 1.12f else 1f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "controlFocusScale",
    )

    Box(
        modifier = modifier
            .size(size)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clip(CircleShape)
            .background(
                if (isFocused) {
                    MediaGridColors.Accent
                } else {
                    MediaGridColors.BgSurface.copy(alpha = 0.72f)
                },
            )
            .border(
                width = 2.dp,
                color = if (isFocused) MediaGridColors.AccentBright else MediaGridColors.BorderStrong,
                shape = CircleShape,
            )
            .clickable(interactionSource = interactionSource, indication = null, onClick = onClick)
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        content(isFocused)
    }
}

@Composable
private fun SeekLabel(text: String, focused: Boolean) {
    Text(
        text = text,
        fontSize = 17.sp,
        fontWeight = FontWeight.Bold,
        fontFamily = FontFamily.Monospace,
        color = if (focused) MediaGridColors.OnAccent else MediaGridColors.TextHi,
    )
}

@Composable
private fun PlayPauseIcon(isPlaying: Boolean, focused: Boolean) {
    val color = if (focused) MediaGridColors.OnAccent else MediaGridColors.TextHi
    androidx.compose.foundation.Canvas(modifier = Modifier.size(30.dp)) {
        if (isPlaying) {
            val barWidth = size.width * 0.26f
            drawRoundRect(
                color = color,
                topLeft = Offset(size.width * 0.12f, 0f),
                size = androidx.compose.ui.geometry.Size(barWidth, size.height),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(barWidth / 3),
            )
            drawRoundRect(
                color = color,
                topLeft = Offset(size.width * 0.62f, 0f),
                size = androidx.compose.ui.geometry.Size(barWidth, size.height),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(barWidth / 3),
            )
        } else {
            val path = Path().apply {
                moveTo(size.width * 0.18f, 0f)
                lineTo(size.width * 0.95f, size.height / 2f)
                lineTo(size.width * 0.18f, size.height)
                close()
            }
            drawPath(path = path, color = color, style = Fill)
        }
    }
}

@Composable
private fun CloseIcon(focused: Boolean) {
    val color = if (focused) MediaGridColors.OnAccent else MediaGridColors.TextHi
    androidx.compose.foundation.Canvas(modifier = Modifier.size(22.dp)) {
        val stroke = Stroke(width = size.width * 0.14f, cap = StrokeCap.Round)
        drawLine(
            color = color,
            start = Offset(0f, 0f),
            end = Offset(size.width, size.height),
            strokeWidth = stroke.width,
            cap = stroke.cap,
        )
        drawLine(
            color = color,
            start = Offset(size.width, 0f),
            end = Offset(0f, size.height),
            strokeWidth = stroke.width,
            cap = stroke.cap,
        )
    }
}

@Composable
private fun ProgressBar(positionMs: Long, durationMs: Long) {
    val fraction = if (durationMs > 0) {
        (positionMs.toFloat() / durationMs).coerceIn(0f, 1f)
    } else {
        0f
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(6.dp)
            .clip(RoundedCornerShape(3.dp))
            .background(MediaGridColors.BorderSubtle),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(fraction)
                .height(6.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(MediaGridColors.AccentBright),
        )
    }
}

@Composable
private fun TimeLabel(text: String) {
    Text(
        text = text,
        fontSize = 14.sp,
        fontWeight = FontWeight.SemiBold,
        fontFamily = FontFamily.Monospace,
        letterSpacing = 1.sp,
        color = MediaGridColors.TextMid,
    )
}

private fun formatTime(ms: Long): String {
    val totalSeconds = ms / 1000
    val hours = totalSeconds / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60

    return if (hours > 0) {
        "%d:%02d:%02d".format(hours, minutes, seconds)
    } else {
        "%d:%02d".format(minutes, seconds)
    }
}
