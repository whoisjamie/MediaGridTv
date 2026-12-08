package uz.mediagrid.tv.feature.registration.data.repository

import android.content.Context
import android.os.Build
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import uz.mediagrid.tv.core.datastore.DeviceDataStore
import uz.mediagrid.tv.core.result.AppResult
import uz.mediagrid.tv.core.result.AppError
import uz.mediagrid.tv.core.result.toAppError
import uz.mediagrid.tv.feature.registration.data.remote.DeviceRegistrationOutcome
import uz.mediagrid.tv.feature.registration.data.remote.RegistrationApi
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceRegisterRequestDto
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceRefreshRequestDto
import uz.mediagrid.tv.feature.registration.domain.model.DeviceConfig
import uz.mediagrid.tv.feature.registration.domain.model.RegistrationStatus
import uz.mediagrid.tv.feature.registration.domain.model.StoredDeviceCredentials
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository

class DeviceCredentialRepositoryImpl(
    private val datastore: DeviceDataStore,
    private val registrationApi: RegistrationApi,
    private val context: Context,
    private val bootstrapSecret: String,
) : DeviceCredentialRepository {

    private val json = Json { ignoreUnknownKeys = true }

    override suspend fun getStoredCredentials(): StoredDeviceCredentials? {
        val storedJson = datastore.getCredentialsJson() ?: return null
        return try {
            json.decodeFromString<StoredDeviceCredentials>(storedJson)
        } catch (_: Exception) {
            null
        }
    }

    override suspend fun getAccessTokenOrNull(): String? {
        return getStoredCredentials()?.accessToken
    }

    override suspend fun ensureAuthenticated(): AppResult<StoredDeviceCredentials> {
        val stored = getStoredCredentials()

        if (stored != null && !stored.isAccessTokenExpired()) {
            return AppResult.success(stored)
        }

        if (stored?.refreshToken != null) {
            return try {
                val response = registrationApi.refreshTokens(
                    DeviceRefreshRequestDto(
                        deviceUuid = stored.deviceUuid,
                        refreshToken = stored.refreshToken,
                    )
                )
                val newCredentials = StoredDeviceCredentials(
                    deviceId = response.data.device.id,
                    deviceUuid = response.data.device.deviceUuid,
                    platform = response.data.device.platform,
                    status = response.data.device.status,
                    credentialVersion = response.data.device.credentialVersion,
                    remoteConfigurationVersion = response.data.device.remoteConfigurationVersion,
                    accessToken = response.data.tokens.accessToken,
                    refreshToken = response.data.tokens.refreshToken,
                    expiresIn = response.data.tokens.expiresIn,
                    accessTokenExpiresAt = java.text.SimpleDateFormat(
                        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                        java.util.Locale.US,
                    ).apply {
                        timeZone = java.util.TimeZone.getTimeZone("UTC")
                    }.format(
                        java.util.Date(
                            System.currentTimeMillis() + response.data.tokens.expiresIn * 1000L
                        )
                    ),
                )
                persistCredentials(newCredentials)
                AppResult.success(newCredentials)
            } catch (e: Exception) {
                // A transport or server failure is not an auth failure — keep the
                // stored refresh token and surface the real problem instead.
                val mapped = e.toAppError()
                return AppResult.error(
                    when (mapped) {
                        AppError.Network, AppError.Timeout, AppError.Server -> mapped
                        else -> AppError.Unauthorized
                    },
                )
            }
        }

        return AppResult.error(AppError.Unauthorized)
    }

    override suspend fun register(platform: String): AppResult<RegistrationStatus> {
        val deviceUuid = getOrCreateDeviceUuid()

        return try {
            val outcome = registrationApi.register(
                request = DeviceRegisterRequestDto(
                    deviceUuid = deviceUuid,
                    platform = platform,
                    manufacturer = Build.MANUFACTURER,
                    model = Build.MODEL,
                    osVersion = Build.VERSION.RELEASE,
                    appVersion = "0.1.0",
                    appVersionCode = 1,
                    capabilities = null,
                ),
                bootstrapSecret = bootstrapSecret,
            )

            when (outcome) {
                is DeviceRegistrationOutcome.Authenticated -> {
                    val response = outcome.response
                    val credentials = StoredDeviceCredentials(
                        deviceId = response.data.device.id,
                        deviceUuid = response.data.device.deviceUuid,
                        platform = response.data.device.platform,
                        status = response.data.device.status,
                        credentialVersion = response.data.device.credentialVersion,
                        remoteConfigurationVersion = response.data.device.remoteConfigurationVersion,
                        accessToken = response.data.tokens.accessToken,
                        refreshToken = response.data.tokens.refreshToken,
                        expiresIn = response.data.tokens.expiresIn,
                        accessTokenExpiresAt = java.text.SimpleDateFormat(
                            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                            java.util.Locale.US,
                        ).apply {
                            timeZone = java.util.TimeZone.getTimeZone("UTC")
                        }.format(
                            java.util.Date(
                                System.currentTimeMillis() + response.data.tokens.expiresIn * 1000L
                            )
                        ),
                    )
                    persistCredentials(credentials)
                    AppResult.success(RegistrationStatus.SUCCESS)
                }

                is DeviceRegistrationOutcome.EnrollmentPending ->
                    AppResult.success(RegistrationStatus.PENDING_ENROLLMENT)

                is DeviceRegistrationOutcome.Rejected -> AppResult.error(
                    AppError.Rejected(
                        statusCode = outcome.statusCode,
                        errorCode = outcome.errorCode,
                        message = outcome.message,
                    ),
                )
            }
        } catch (e: Exception) {
            AppResult.error(e.toAppError())
        }
    }

    override suspend fun getDeviceConfig(): AppResult<DeviceConfig> {
        return try {
            val token = getAccessTokenOrNull() ?: return AppResult.error(AppError.Unauthorized)
            val response = registrationApi.getDeviceConfig(token)

            AppResult.success(
                DeviceConfig(
                    deviceId = response.data.device.id,
                    deviceUuid = response.data.device.deviceUuid,
                    platform = response.data.device.platform,
                    status = response.data.device.status,
                    credentialVersion = response.data.device.credentialVersion,
                    remoteConfigurationVersion = response.data.device.remoteConfigurationVersion,
                    serverTime = response.data.serverTime,
                    commandWebSocketPath = response.data.commandWebSocketPath,
                )
            )
        } catch (e: Exception) {
            AppResult.error(e.toAppError())
        }
    }

    override suspend fun clearCredentials() {
        datastore.clearAll()
    }

    private suspend fun getOrCreateDeviceUuid(): String {
        val stored = datastore.getDeviceUuid()
        if (stored != null) return stored

        val uuid = java.util.UUID.randomUUID().toString()
        datastore.saveDeviceUuid(uuid)
        return uuid
    }

    private suspend fun persistCredentials(credentials: StoredDeviceCredentials) {
        datastore.saveCredentialsJson(json.encodeToString(credentials))
    }
}
