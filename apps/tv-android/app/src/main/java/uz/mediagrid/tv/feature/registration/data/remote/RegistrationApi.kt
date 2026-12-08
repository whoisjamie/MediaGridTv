package uz.mediagrid.tv.feature.registration.data.remote

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import uz.mediagrid.tv.core.network.bodyOrApiError
import uz.mediagrid.tv.feature.registration.data.remote.dto.ApiErrorResponseDto
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceAuthResponseDto
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceConfigResponseDto
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceEnrollmentPendingDto
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceRefreshRequestDto
import uz.mediagrid.tv.feature.registration.data.remote.dto.DeviceRegisterRequestDto

sealed interface DeviceRegistrationOutcome {
    data class Authenticated(val response: DeviceAuthResponseDto) : DeviceRegistrationOutcome
    data class EnrollmentPending(val response: DeviceEnrollmentPendingDto) :
        DeviceRegistrationOutcome
    data class Rejected(
        val statusCode: Int,
        val errorCode: String?,
        val message: String?,
    ) : DeviceRegistrationOutcome
}

class RegistrationApi(private val client: HttpClient) {

    suspend fun register(
        request: DeviceRegisterRequestDto,
        bootstrapSecret: String,
    ): DeviceRegistrationOutcome {
        val response: HttpResponse = client.post("/api/v1/device/register") {
            header("x-device-bootstrap-secret", bootstrapSecret)
            contentType(ContentType.Application.Json)
            setBody(request)
        }

        return when {
            response.status == HttpStatusCode.Accepted ->
                DeviceRegistrationOutcome.EnrollmentPending(response.body())

            response.status.isSuccess() ->
                DeviceRegistrationOutcome.Authenticated(response.body())

            else -> {
                val error = runCatching { response.body<ApiErrorResponseDto>() }
                    .getOrNull()
                    ?.error
                DeviceRegistrationOutcome.Rejected(
                    statusCode = response.status.value,
                    errorCode = error?.code,
                    message = error?.message,
                )
            }
        }
    }

    suspend fun refreshTokens(request: DeviceRefreshRequestDto): DeviceAuthResponseDto {
        return client.post("/api/v1/device/token/refresh") {
            contentType(ContentType.Application.Json)
            setBody(request)
        }.bodyOrApiError()
    }

    suspend fun getDeviceConfig(accessToken: String): DeviceConfigResponseDto {
        return client.get("/api/v1/device/config") {
            header(HttpHeaders.Authorization, "Bearer $accessToken")
        }.bodyOrApiError()
    }
}
