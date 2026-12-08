package uz.mediagrid.tv.core.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/**
 * MediaGrid TV design tokens, mirroring the MediaGrid Television design reference
 * (same palette family as the web admin "Control" theme).
 */
object MediaGridColors {
    val BgApp = Color(0xFF05070C)
    val BgSurface = Color(0xFF101B2E)
    val BgInset = Color(0xFF0A111E)
    val BorderSubtle = Color(0xFF1E2C44)
    val BorderStrong = Color(0xFF2C4066)
    val TextHi = Color(0xFFF3F7FC)
    val TextMid = Color(0xFFAEBED4)
    val TextLow = Color(0xFF7488A6)
    val Accent = Color(0xFF18A8D6)
    val AccentBright = Color(0xFF34C2EC)
    val AccentTint = Color(0x3818A8D6)
    val OnAccent = Color(0xFF04222E)
    val Online = Color(0xFF35D6A0)
    val Scheduled = Color(0xFF4C8DFF)
    val Warning = Color(0xFFF5A623)
    val Failed = Color(0xFFF5555D)
    val FailedSoft = Color(0xFFF5959A)
    val GradientCenter = Color(0xFF101B30)
    val GradientEdge = Color(0xFF070B13)
}

private val TvDarkColorScheme = darkColorScheme(
    primary = MediaGridColors.Accent,
    onPrimary = MediaGridColors.OnAccent,
    secondary = MediaGridColors.Online,
    onSecondary = MediaGridColors.OnAccent,
    tertiary = MediaGridColors.Scheduled,
    onTertiary = MediaGridColors.TextHi,
    background = MediaGridColors.BgApp,
    onBackground = MediaGridColors.TextHi,
    surface = MediaGridColors.BgSurface,
    onSurface = MediaGridColors.TextHi,
    surfaceVariant = MediaGridColors.BgInset,
    onSurfaceVariant = MediaGridColors.TextMid,
    outline = MediaGridColors.BorderSubtle,
    error = MediaGridColors.Failed,
    onError = MediaGridColors.TextHi,
    errorContainer = Color(0x29F5555D),
    onErrorContainer = MediaGridColors.FailedSoft,
)

@Composable
fun MediaGridTvTheme(
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = TvDarkColorScheme,
        content = content
    )
}
