package uz.mediagrid.tv.feature.home.presentation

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
import uz.mediagrid.tv.feature.command.data.AgentConnectionState
import uz.mediagrid.tv.feature.command.data.DeviceCommandAgent
import uz.mediagrid.tv.feature.home.data.mapper.toDomain
import uz.mediagrid.tv.feature.home.data.remote.CatalogApi
import uz.mediagrid.tv.feature.home.domain.model.CatalogVideo
import uz.mediagrid.tv.feature.registration.domain.model.DeviceConfig
import uz.mediagrid.tv.feature.registration.domain.model.StoredDeviceCredentials
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository

data class HomeUiState(
    val deviceConfig: DeviceConfig? = null,
    val credentials: StoredDeviceCredentials? = null,
    val connectionState: AgentConnectionState = AgentConnectionState.IDLE,
    val isLoading: Boolean = false,
    val error: AppError? = null,
    val videos: List<CatalogVideo> = emptyList(),
    val isCatalogLoading: Boolean = false,
    val catalogError: AppError? = null,
    val lastPlayedVideoId: String? = null,
    val isLoggedOut: Boolean = false,
)

sealed interface HomeEvent {
    data object RefreshClicked : HomeEvent
    data object LogoutClicked : HomeEvent
    /** Fired when the screen (re)enters composition, e.g. returning from the player. */
    data object ScreenResumed : HomeEvent
    /** Fired periodically by the home screen poller while it is visible. */
    data object AutoRefreshTick : HomeEvent
    /** [displayTitle] is resolved at the click site where the UI language is known. */
    data class VideoClicked(val video: CatalogVideo, val displayTitle: String) : HomeEvent
}

class HomeViewModel(
    private val credentialRepository: DeviceCredentialRepository,
    private val commandAgent: DeviceCommandAgent,
    private val catalogApi: CatalogApi,
) : ViewModel() {

    private val _state = MutableStateFlow(HomeUiState())
    val state = _state.asStateFlow()

    init {
        loadDeviceInfo()
        viewModelScope.launch {
            commandAgent.connectionState.collect { connection ->
                _state.update { it.copy(connectionState = connection) }
            }
        }
    }

    fun onEvent(event: HomeEvent) {
        when (event) {
            HomeEvent.RefreshClicked -> loadDeviceInfo()
            HomeEvent.LogoutClicked -> logout()
            HomeEvent.ScreenResumed -> refreshCatalogSilently()
            HomeEvent.AutoRefreshTick -> refreshCatalogSilently()
            is HomeEvent.VideoClicked -> {
                _state.update { it.copy(lastPlayedVideoId = event.video.id) }
                commandAgent.startLocalPlayback(event.video.id, event.displayTitle)
            }
        }
    }

    private fun loadDeviceInfo() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, error = null) }

            val credentials = credentialRepository.getStoredCredentials()
            _state.update { it.copy(credentials = credentials) }

            when (val result = credentialRepository.ensureAuthenticated()) {
                is AppResult.Success -> {
                    when (val configResult = credentialRepository.getDeviceConfig()) {
                        is AppResult.Success -> {
                            _state.update {
                                it.copy(
                                    deviceConfig = configResult.data,
                                    isLoading = false,
                                )
                            }
                            commandAgent.start(webSocketUrl(configResult.data.commandWebSocketPath))
                            loadCatalog(result.data.accessToken)
                        }
                        is AppResult.Error -> handleLoadError(configResult.error)
                    }
                }
                is AppResult.Error -> handleLoadError(result.error)
            }
        }
    }

    private fun loadCatalog(accessToken: String) {
        viewModelScope.launch {
            _state.update { it.copy(isCatalogLoading = true, catalogError = null) }

            try {
                val response = catalogApi.getVideos(accessToken)
                val nextVideos = response.data.videos.map {
                    it.toDomain(BuildConfig.DEFAULT_API_BASE_URL)
                }
                _state.update { current ->
                    // Thumbnail URLs embed a fresh signed token on every fetch, so
                    // compare content identity with thumbnails ignored and keep the
                    // old list instance when nothing changed — an unchanged catalog
                    // must not recompose the grid or move D-pad focus. Trade-off: a
                    // thumbnail-only swap is not picked up until a full reload.
                    val unchanged = current.videos.map { it.copy(thumbnailUrl = null) } ==
                        nextVideos.map { it.copy(thumbnailUrl = null) }
                    current.copy(
                        videos = if (unchanged) current.videos else nextVideos,
                        isCatalogLoading = false,
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(isCatalogLoading = false, catalogError = e.toAppError()) }
            }
        }
    }

    /**
     * Refreshes the catalog in place so a video published while the TV was
     * idle or playing shows up without a manual refresh. The current grid
     * stays on screen; failures keep the stale list rather than replacing
     * content with an error (except Unauthorized, which self-heals).
     */
    private fun refreshCatalogSilently() {
        val current = _state.value
        if (current.deviceConfig == null || current.isLoading || current.isCatalogLoading) return

        viewModelScope.launch {
            when (val result = credentialRepository.ensureAuthenticated()) {
                is AppResult.Success -> loadCatalog(result.data.accessToken)
                is AppResult.Error ->
                    if (result.error == AppError.Unauthorized) handleLoadError(result.error)
            }
        }
    }

    private fun logout() {
        viewModelScope.launch {
            commandAgent.stop()
            credentialRepository.clearCredentials()
            _state.update { it.copy(isLoggedOut = true) }
        }
    }

    /**
     * Unauthorized means the stored credentials are no longer valid on the
     * server (revoked, credential version bumped, or the backend database was
     * reset). A TV cannot recover by retrying, so wipe the stale credentials
     * and return to registration, which self-heals in auto-enrollment mode.
     */
    private suspend fun handleLoadError(error: AppError) {
        if (error == AppError.Unauthorized) {
            commandAgent.stop()
            credentialRepository.clearCredentials()
            _state.update { it.copy(isLoading = false, isLoggedOut = true) }
        } else {
            _state.update { it.copy(isLoading = false, error = error) }
        }
    }

    private fun webSocketUrl(path: String): String =
        BuildConfig.DEFAULT_API_BASE_URL
            .replaceFirst("https://", "wss://")
            .replaceFirst("http://", "ws://") + path
}
