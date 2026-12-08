package uz.mediagrid.tv.core.network

import io.ktor.client.call.body
import io.ktor.client.statement.HttpResponse
import io.ktor.http.isSuccess
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * A non-2xx API response. Carries the status code and the backend error
 * envelope so [uz.mediagrid.tv.core.result.toAppError] can map it to a
 * typed [uz.mediagrid.tv.core.result.AppError] instead of falling through
 * to an unknown-error message.
 */
class ApiHttpException(
    val statusCode: Int,
    val errorCode: String?,
    val serverMessage: String?,
) : Exception("HTTP $statusCode ${errorCode ?: ""}")

@Serializable
internal data class ApiErrorEnvelopeDto(
    @SerialName("error") val error: ApiErrorBodyDto? = null,
)

@Serializable
internal data class ApiErrorBodyDto(
    @SerialName("code") val code: String? = null,
    @SerialName("message") val message: String? = null,
)

/**
 * Deserializes the body on success; on any error status parses the backend
 * error envelope and throws [ApiHttpException].
 */
suspend inline fun <reified T> HttpResponse.bodyOrApiError(): T {
    if (status.isSuccess()) {
        return body()
    }
    throw toApiHttpException()
}

suspend fun HttpResponse.toApiHttpException(): ApiHttpException {
    val error = runCatching { body<ApiErrorEnvelopeDto>() }.getOrNull()?.error
    return ApiHttpException(
        statusCode = status.value,
        errorCode = error?.code,
        serverMessage = error?.message,
    )
}
