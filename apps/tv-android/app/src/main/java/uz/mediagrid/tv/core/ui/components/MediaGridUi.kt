package uz.mediagrid.tv.core.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import uz.mediagrid.tv.core.i18n.AppLanguage
import uz.mediagrid.tv.core.i18n.LocalAppLanguage
import uz.mediagrid.tv.core.i18n.LocalOnLanguageChange
import uz.mediagrid.tv.core.ui.theme.MediaGridColors

/** Radial "startup" backdrop from the MediaGrid Television design. */
fun Modifier.mediaGridBackdrop(): Modifier = background(
    Brush.radialGradient(
        colors = listOf(MediaGridColors.GradientCenter, MediaGridColors.GradientEdge),
        radius = 1600f,
    )
)

/** Rounded-square grid logo (four tiles, two dimmed) drawn to scale. */
@Composable
fun GridLogo(size: Dp, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.size(size)) {
        val unit = this.size.width / 26f
        val frame = CornerRadius(7f * unit)
        val tile = CornerRadius(1.6f * unit)

        drawRoundRect(
            color = MediaGridColors.AccentTint,
            topLeft = Offset(unit, unit),
            size = Size(24f * unit, 24f * unit),
            cornerRadius = frame,
        )
        drawRoundRect(
            color = MediaGridColors.Accent,
            topLeft = Offset(unit, unit),
            size = Size(24f * unit, 24f * unit),
            cornerRadius = frame,
            style = Stroke(width = 1.5f * unit),
        )

        fun tileAt(x: Float, y: Float, alpha: Float) = drawRoundRect(
            color = MediaGridColors.Accent.copy(alpha = alpha),
            topLeft = Offset(x * unit, y * unit),
            size = Size(6f * unit, 6f * unit),
            cornerRadius = tile,
        )
        tileAt(6f, 6f, 1f)
        tileAt(14f, 6f, 0.45f)
        tileAt(6f, 14f, 0.45f)
        tileAt(14f, 14f, 1f)
    }
}

/** Centered logo + "MediaGrid" + letterspaced "TELEVISION" wordmark with a soft breathing pulse. */
@Composable
fun BrandBlock(modifier: Modifier = Modifier, logoSize: Dp = 88.dp) {
    val breathing by rememberInfiniteTransition(label = "brand")
        .animateFloat(
            initialValue = 1f,
            targetValue = 0.86f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1600, easing = LinearEasing),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "brandBreathing",
        )

    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        GridLogo(
            size = logoSize,
            modifier = Modifier.graphicsLayer { alpha = breathing },
        )
        Spacer(modifier = Modifier.height(28.dp))
        Text(
            text = "MediaGrid",
            fontSize = 44.sp,
            fontWeight = FontWeight.Bold,
            color = MediaGridColors.TextHi,
        )
        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = "TELEVISION",
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = FontFamily.Monospace,
            letterSpacing = 7.sp,
            color = MediaGridColors.TextLow,
        )
    }
}

/** Mono, letterspaced section label ("DEVICE STATUS", "LG WEBOS"-style eyebrow). */
@Composable
fun Eyebrow(text: String, modifier: Modifier = Modifier, color: Color = MediaGridColors.AccentBright) {
    Text(
        text = text,
        modifier = modifier,
        fontSize = 14.sp,
        fontWeight = FontWeight.SemiBold,
        fontFamily = FontFamily.Monospace,
        letterSpacing = 3.sp,
        color = color,
    )
}

/** Small pulsing status dot (online indicator). */
@Composable
fun PulsingDot(color: Color, modifier: Modifier = Modifier, size: Dp = 10.dp) {
    val pulse by rememberInfiniteTransition(label = "dot")
        .animateFloat(
            initialValue = 1f,
            targetValue = 0.35f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 900, easing = LinearEasing),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "dotPulse",
        )

    Box(
        modifier = modifier
            .size(size)
            .graphicsLayer { alpha = pulse }
            .background(color, RoundedCornerShape(percent = 50)),
    )
}

/** D-pad selectable EN / RU / UZ chips bound to the app-language composition locals. */
@Composable
fun LanguageChips(modifier: Modifier = Modifier) {
    val current = LocalAppLanguage.current
    val onChange = LocalOnLanguageChange.current

    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        AppLanguage.entries.forEach { language ->
            val interactionSource = remember { MutableInteractionSource() }
            val isFocused by interactionSource.collectIsFocusedAsState()
            val isActive = language == current

            Text(
                text = language.label,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                fontFamily = FontFamily.Monospace,
                color = if (isActive) MediaGridColors.OnAccent else MediaGridColors.TextMid,
                modifier = Modifier
                    .clip(RoundedCornerShape(7.dp))
                    .background(
                        if (isActive) MediaGridColors.Accent else MediaGridColors.BgInset,
                        RoundedCornerShape(7.dp),
                    )
                    .border(
                        width = 2.dp,
                        color = if (isFocused) MediaGridColors.AccentBright else Color.Transparent,
                        shape = RoundedCornerShape(7.dp),
                    )
                    .clickable(
                        interactionSource = interactionSource,
                        indication = null,
                    ) { onChange(language) }
                    .padding(horizontal = 12.dp, vertical = 7.dp),
            )
        }
    }
}

/**
 * D-pad friendly button: accent fill with dark text, springy focus scale, and a
 * bright focus ring — the "premium" focus treatment from the TV design.
 *
 * Pass `Modifier.focusRequester(...)` through [modifier] when initial focus is needed.
 */
@Composable
fun TvPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    danger: Boolean = false,
    compact: Boolean = false,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val isFocused by interactionSource.collectIsFocusedAsState()
    val scale by animateFloatAsState(
        targetValue = if (isFocused) 1.06f else 1f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "focusScale",
    )
    val ringAlpha by animateFloatAsState(
        targetValue = if (isFocused) 1f else 0f,
        animationSpec = tween(durationMillis = 160),
        label = "focusRing",
    )

    val container = if (danger) Color(0x29F5555D) else MediaGridColors.Accent
    val content = if (danger) MediaGridColors.FailedSoft else MediaGridColors.OnAccent
    val ring = if (danger) MediaGridColors.Failed else MediaGridColors.AccentBright

    Button(
        onClick = onClick,
        modifier = modifier
            .then(
                if (compact) {
                    Modifier.defaultMinSize(minWidth = 150.dp).height(50.dp)
                } else {
                    Modifier.width(306.dp).height(62.dp)
                },
            )
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .border(
                width = 3.dp,
                color = ring.copy(alpha = ringAlpha),
                shape = RoundedCornerShape(12.dp),
            )
            .padding(3.dp),
        shape = RoundedCornerShape(10.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = container,
            contentColor = content,
        ),
        interactionSource = interactionSource,
    ) {
        Text(
            text = text,
            fontSize = if (compact) 15.sp else 17.sp,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
        )
    }
}

/**
 * D-pad confirmation dialog for destructive actions. Cancel is focused by
 * default so a double OK-press never confirms by accident; BACK dismisses.
 */
@Composable
fun TvConfirmDialog(
    title: String,
    message: String,
    confirmText: String,
    cancelText: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    val cancelFocus = remember { FocusRequester() }

    Dialog(onDismissRequest = onDismiss) {
        LaunchedEffect(Unit) {
            runCatching { cancelFocus.requestFocus() }
        }

        Column(
            modifier = Modifier
                .width(560.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(MediaGridColors.BgSurface)
                .border(1.dp, MediaGridColors.BorderStrong, RoundedCornerShape(20.dp))
                .padding(horizontal = 36.dp, vertical = 32.dp),
        ) {
            Text(
                text = title,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = MediaGridColors.TextHi,
            )
            Spacer(modifier = Modifier.height(12.dp))
            Text(
                text = message,
                fontSize = 16.sp,
                color = MediaGridColors.TextMid,
            )
            Spacer(modifier = Modifier.height(30.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                TvPrimaryButton(
                    text = cancelText,
                    onClick = onDismiss,
                    modifier = Modifier
                        .weight(1f)
                        .focusRequester(cancelFocus),
                    compact = true,
                )
                TvPrimaryButton(
                    text = confirmText,
                    onClick = onConfirm,
                    modifier = Modifier.weight(1f),
                    danger = true,
                    compact = true,
                )
            }
        }
    }
}
