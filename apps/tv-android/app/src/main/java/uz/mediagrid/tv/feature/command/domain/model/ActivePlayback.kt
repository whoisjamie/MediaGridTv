package uz.mediagrid.tv.feature.command.domain.model

/**
 * The playback job the TV is currently executing. Command/broadcast ids are
 * null when the viewer started playback locally from the home library.
 */
data class ActivePlayback(
    val commandId: String?,
    val broadcastEventId: String?,
    val videoId: String,
    val isCountdownRequired: Boolean,
    /** Broadcasts always play through; only viewer-started local playback can be dismissed. */
    val allowDismiss: Boolean,
    /** Display title, known only for viewer-started library playback. */
    val title: String? = null,
)
