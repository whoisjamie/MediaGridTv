package uz.mediagrid.tv.feature.registration.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uz.mediagrid.tv.core.result.AppError
import uz.mediagrid.tv.feature.registration.domain.model.RegistrationStatus
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository

data class RegistrationUiState(
    val status: RegistrationStatus? = null,
    val isLoading: Boolean = false,
    val error: AppError? = null,
    val isRegistered: Boolean = false,
)

sealed interface RegistrationEvent {
    data object RegisterClicked : RegistrationEvent
    data object RetryClicked : RegistrationEvent
}

class RegistrationViewModel(
    private val credentialRepository: DeviceCredentialRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(RegistrationUiState())
    val state = _state.asStateFlow()

    init {
        checkExistingRegistration()
    }

    private fun checkExistingRegistration() {
        viewModelScope.launch {
            val stored = credentialRepository.getStoredCredentials()
            if (stored != null) {
                _state.update {
                    it.copy(isRegistered = true)
                }
            }
        }
    }

    fun onEvent(event: RegistrationEvent) {
        when (event) {
            RegistrationEvent.RegisterClicked -> register()
            RegistrationEvent.RetryClicked -> register()
        }
    }

    private fun register() {
        if (uz.mediagrid.tv.BuildConfig.DEVICE_BOOTSTRAP_SECRET.isBlank()) {
            _state.update { it.copy(isLoading = false, error = AppError.NotConfigured) }
            return
        }

        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, error = null) }

            val platform = determinePlatform()

            when (val result = credentialRepository.register(platform)) {
                is uz.mediagrid.tv.core.result.AppResult.Success -> {
                    when (result.data) {
                        RegistrationStatus.SUCCESS -> {
                            _state.update {
                                it.copy(
                                    status = RegistrationStatus.SUCCESS,
                                    isLoading = false,
                                    isRegistered = true,
                                )
                            }
                        }
                        RegistrationStatus.PENDING_ENROLLMENT -> {
                            _state.update {
                                it.copy(
                                    status = RegistrationStatus.PENDING_ENROLLMENT,
                                    isLoading = false,
                                )
                            }
                        }
                        RegistrationStatus.ERROR -> {
                            _state.update {
                                it.copy(
                                    isLoading = false,
                                    error = AppError.Unknown(),
                                )
                            }
                        }
                    }
                }
                is uz.mediagrid.tv.core.result.AppResult.Error -> {
                    _state.update {
                        it.copy(
                            isLoading = false,
                            error = result.error,
                        )
                    }
                }
            }
        }
    }

    private fun determinePlatform(): String {
        return try {
            uz.mediagrid.tv.BuildConfig.PLATFORM_NAME
        } catch (_: Exception) {
            "ANDROID_TV"
        }
    }
}
