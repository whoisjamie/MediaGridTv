package uz.mediagrid.tv.feature.registration.data.remote.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class DeviceRegisterRequestDto(
    @SerialName("deviceUuid") val deviceUuid: String,
    @SerialName("platform") val platform: String,
    @SerialName("manufacturer") val manufacturer: String? = null,
    @SerialName("model") val model: String? = null,
    @SerialName("osVersion") val osVersion: String? = null,
    @SerialName("appVersion") val appVersion: String? = null,
    @SerialName("appVersionCode") val appVersionCode: Int? = null,
    @SerialName("capabilities") val capabilities: Map<String, String>? = null,
)

@Serializable
data class DeviceRefreshRequestDto(
    @SerialName("deviceUuid") val deviceUuid: String,
    @SerialName("refreshToken") val refreshToken: String,
)

@Serializable
data class DeviceAuthResponseDto(
    @SerialName("data") val data: DeviceAuthDataDto,
)

@Serializable
data class DeviceAuthDataDto(
    @SerialName("device") val device: DeviceDto,
    @SerialName("tokens") val tokens: DeviceTokenPairDto,
)

@Serializable
data class DeviceDto(
    @SerialName("id") val id: String,
    @SerialName("deviceUuid") val deviceUuid: String,
    @SerialName("platform") val platform: String,
    @SerialName("status") val status: String,
    @SerialName("credentialVersion") val credentialVersion: Int,
    @SerialName("remoteConfigurationVersion") val remoteConfigurationVersion: Int,
)

@Serializable
data class DeviceTokenPairDto(
    @SerialName("accessToken") val accessToken: String,
    @SerialName("refreshToken") val refreshToken: String,
    @SerialName("expiresIn") val expiresIn: Int,
)

@Serializable
data class DeviceEnrollmentPendingDto(
    @SerialName("data") val data: EnrollmentDataDto,
)

@Serializable
data class EnrollmentDataDto(
    @SerialName("enrollment") val enrollment: EnrollmentDto,
)

@Serializable
data class EnrollmentDto(
    @SerialName("id") val id: String,
    @SerialName("deviceUuid") val deviceUuid: String,
    @SerialName("platform") val platform: String,
    @SerialName("status") val status: String,
    @SerialName("manufacturer") val manufacturer: String? = null,
    @SerialName("model") val model: String? = null,
    @SerialName("lastRequestedAt") val lastRequestedAt: String,
)

@Serializable
data class ApiErrorResponseDto(
    @SerialName("error") val error: ApiErrorDto? = null,
)

@Serializable
data class ApiErrorDto(
    @SerialName("code") val code: String? = null,
    @SerialName("message") val message: String? = null,
)

@Serializable
data class DeviceConfigResponseDto(
    @SerialName("data") val data: DeviceConfigDataDto,
)

@Serializable
data class DeviceConfigDataDto(
    @SerialName("device") val device: DeviceDto,
    @SerialName("serverTime") val serverTime: String,
    @SerialName("commandWebSocketPath") val commandWebSocketPath: String,
)
