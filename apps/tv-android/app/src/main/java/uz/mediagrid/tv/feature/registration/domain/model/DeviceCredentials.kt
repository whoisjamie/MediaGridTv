package uz.mediagrid.tv.feature.registration.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class StoredDeviceCredentials(
    @SerialName("deviceId") val deviceId: String,
    @SerialName("deviceUuid") val deviceUuid: String,
    @SerialName("platform") val platform: String,
    @SerialName("status") val status: String,
    @SerialName("credentialVersion") val credentialVersion: Int,
    @SerialName("remoteConfigurationVersion") val remoteConfigurationVersion: Int,
    @SerialName("accessToken") val accessToken: String,
    @SerialName("refreshToken") val refreshToken: String,
    @SerialName("expiresIn") val expiresIn: Int,
    @SerialName("accessTokenExpiresAt") val accessTokenExpiresAt: String,
) {
    fun isAccessTokenExpired(nowMs: Long = System.currentTimeMillis()): Boolean {
        val expiresAtMs = try {
            java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.parse(accessTokenExpiresAt)?.time ?: Long.MAX_VALUE
        } catch (_: Exception) {
            Long.MAX_VALUE
        }
        return nowMs >= expiresAtMs - 60_000 // 1 minute skew
    }
}

@Serializable
data class DeviceConfig(
    @SerialName("deviceId") val deviceId: String,
    @SerialName("deviceUuid") val deviceUuid: String,
    @SerialName("platform") val platform: String,
    @SerialName("status") val status: String,
    @SerialName("credentialVersion") val credentialVersion: Int,
    @SerialName("remoteConfigurationVersion") val remoteConfigurationVersion: Int,
    @SerialName("serverTime") val serverTime: String,
    @SerialName("commandWebSocketPath") val commandWebSocketPath: String,
)

enum class RegistrationStatus {
    SUCCESS,
    PENDING_ENROLLMENT,
    ERROR,
}
