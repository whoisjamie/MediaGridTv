package uz.mediagrid.tv.feature.registration.domain.repository

import uz.mediagrid.tv.core.result.AppResult
import uz.mediagrid.tv.feature.registration.domain.model.DeviceConfig
import uz.mediagrid.tv.feature.registration.domain.model.RegistrationStatus
import uz.mediagrid.tv.feature.registration.domain.model.StoredDeviceCredentials

interface DeviceCredentialRepository {

    suspend fun getStoredCredentials(): StoredDeviceCredentials?

    suspend fun getAccessTokenOrNull(): String?

    suspend fun ensureAuthenticated(): AppResult<StoredDeviceCredentials>

    suspend fun register(platform: String): AppResult<RegistrationStatus>

    suspend fun getDeviceConfig(): AppResult<DeviceConfig>

    suspend fun clearCredentials()
}
