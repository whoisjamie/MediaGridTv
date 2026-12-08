package uz.mediagrid.tv.feature.playback.presentation

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uz.mediagrid.tv.BuildConfig
import uz.mediagrid.tv.core.result.AppError
import uz.mediagrid.tv.core.result.AppResult
import uz.mediagrid.tv.core.result.toAppError
import uz.mediagrid.tv.feature.analytics.data.remote.AnalyticsApi
import uz.mediagrid.tv.feature.analytics.data.remote.CompleteSessionRequestDto
import uz.mediagrid.tv.feature.analytics.data.remote.CreateSessionRequestDto
import uz.mediagrid.tv.feature.command.data.DeviceCommandAgent
import uz.mediagrid.tv.feature.command.domain.model.ActivePlayback
import uz.mediagrid.tv.feature.playback.data.remote.PlaybackApi
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository

data class PlayerUiState(
    val manifestUrl: String? = null,
    val title: String? = null,
    val isLoading: Boolean = true,
    val isCountdownRequired: Boolean = false,
    val error: AppError? = null,
    val allowDismiss: Boolean = true,
)

class PlayerViewModel(
    private val agent: DeviceCommandAgent,
    private val playbackApi: PlaybackApi,
    private val analyticsApi: AnalyticsApi,
    private val credentialRepository: DeviceCredentialRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(PlayerUiState())
    val state = _state.asStateFlow()

    private var playback: ActivePlayback? = null
    private var sessionId: String? = null
    private var loadStartedAtMs = 0L

    init {
        viewModelScope.launch {
            agent.activePlayback.collect { active ->
                // Exit (active == null) is handled by navigation; only react to new jobs.
                if (active != null && active != playback) {
                    playback = active
                    playCurrent()
                }
            }
        }
    }

    fun onVideoEnded(positionMs: Long) {
        viewModelScope.launch {
            completeSession(positionMs, completed = true)
            agent.clearPlayback()
        }
    }

    fun onPlaybackStarted() {
        val current = playback ?: return
        val startupTimeMs = (System.currentTimeMillis() - loadStartedAtMs).toDouble()
        viewModelScope.launch {
            val token = accessTokenOrNull() ?: return@launch
            sessionId = runCatching {
                analyticsApi.createSession(
                    CreateSessionRequestDto(
                        videoId = current.videoId,
                        broadcastEventId = current.broadcastEventId,
                        startupTimeMs = startupTimeMs,
                    ),
                    token,
                ).data.session.id
            }.onFailure { Log.w(TAG, "createSession failed: ${it.message}") }.getOrNull()
        }
    }

    fun onPlaybackError(positionMs: Long) {
        viewModelScope.launch {
            completeSession(positionMs, completed = false)
            _state.update { it.copy(isLoading = false, error = AppError.Server) }
        }
    }

    fun onExit(positionMs: Long) {
        viewModelScope.launch {
            completeSession(positionMs, completed = false)
            agent.clearPlayback()
        }
    }

    private suspend fun playCurrent() {
        val current = playback ?: run {
            agent.clearPlayback()
            return
        }
        sessionId = null
        loadStartedAtMs = System.currentTimeMillis()
        _state.update {
            it.copy(
                isLoading = true,
                isCountdownRequired = current.isCountdownRequired,
                error = null,
                manifestUrl = null,
                title = current.title,
                allowDismiss = current.allowDismiss,
            )
        }

        val token = accessTokenOrNull()
        if (token == null) {
            _state.update { it.copy(isLoading = false, error = AppError.Unauthorized) }
            return
        }

        try {
            val response = playbackApi.getPlaybackToken(current.videoId, token)
            val absoluteManifestUrl =
                BuildConfig.DEFAULT_API_BASE_URL + response.data.playback.manifestUrl
            _state.update { it.copy(manifestUrl = absoluteManifestUrl, isLoading = false) }
        } catch (e: Exception) {
            _state.update { it.copy(isLoading = false, error = e.toAppError()) }
        }
    }

    private suspend fun completeSession(positionMs: Long, completed: Boolean) {
        val id = sessionId ?: return
        sessionId = null
        val token = accessTokenOrNull() ?: return
        runCatching {
            analyticsApi.completeSession(
                id,
                CompleteSessionRequestDto(
                    positionMs = positionMs.toDouble(),
                    completed = completed,
                ),
                token,
            )
        }.onFailure { Log.w(TAG, "completeSession failed: ${it.message}") }
    }

    private suspend fun accessTokenOrNull(): String? =
        (credentialRepository.ensureAuthenticated() as? AppResult.Success)?.data?.accessToken

    private companion object {
        const val TAG = "PlayerViewModel"
    }
}
