package uz.mediagrid.tv.feature.analytics.data.remote

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class CreateSessionRequestDto(
    @SerialName("videoId") val videoId: String,
    @SerialName("broadcastEventId") val broadcastEventId: String? = null,
    @SerialName("startedAt") val startedAt: String? = null,
    @SerialName("startupTimeMs") val startupTimeMs: Double? = null,
    @SerialName("positionMs") val positionMs: Double? = null,
)

@Serializable
data class PlaybackSessionResponseDto(
    @SerialName("data") val data: SessionDataDto,
)

@Serializable
data class SessionDataDto(
    @SerialName("session") val session: PlaybackSessionDto,
)

@Serializable
data class PlaybackSessionDto(
    @SerialName("id") val id: String,
    @SerialName("deviceId") val deviceId: String,
    @SerialName("videoId") val videoId: String,
    @SerialName("broadcastEventId") val broadcastEventId: String? = null,
    @SerialName("startedAt") val startedAt: String,
    @SerialName("endedAt") val endedAt: String? = null,
    @SerialName("maximumPositionMs") val maximumPositionMs: Double,
    @SerialName("watchedPercentage") val watchedPercentage: Double,
    @SerialName("countedAsView") val countedAsView: Boolean,
    @SerialName("completed") val completed: Boolean,
    @SerialName("startupTimeMs") val startupTimeMs: Double? = null,
)

@Serializable
data class PlaybackEventRequestDto(
    @SerialName("sessionId") val sessionId: String? = null,
    @SerialName("videoId") val videoId: String,
    @SerialName("type") val type: String,
    @SerialName("positionMs") val positionMs: Double? = null,
    @SerialName("details") val details: Map<String, kotlinx.serialization.json.JsonElement>? = null,
    @SerialName("occurredAt") val occurredAt: String? = null,
)

@Serializable
data class RecordEventsRequestDto(
    @SerialName("events") val events: List<PlaybackEventRequestDto>,
)

@Serializable
data class RecordEventsResponseDto(
    @SerialName("data") val data: RecordEventsDataDto,
)

@Serializable
data class RecordEventsDataDto(
    @SerialName("accepted") val accepted: Int,
)

@Serializable
data class CompleteSessionRequestDto(
    @SerialName("endedAt") val endedAt: String? = null,
    @SerialName("positionMs") val positionMs: Double? = null,
    @SerialName("completed") val completed: Boolean? = null,
)

class AnalyticsApi(
    private val client: HttpClient,
) {

    suspend fun createSession(
        request: CreateSessionRequestDto,
        accessToken: String,
    ): PlaybackSessionResponseDto {
        return client.post("/api/v1/device/playback/session") {
            header(HttpHeaders.Authorization, "Bearer $accessToken")
            contentType(ContentType.Application.Json)
            setBody(request)
        }.body()
    }

    suspend fun recordEvents(
        request: RecordEventsRequestDto,
        accessToken: String,
    ): RecordEventsResponseDto {
        return client.post("/api/v1/device/playback/events") {
            header(HttpHeaders.Authorization, "Bearer $accessToken")
            contentType(ContentType.Application.Json)
            setBody(request)
        }.body()
    }

    suspend fun completeSession(
        sessionId: String,
        request: CompleteSessionRequestDto,
        accessToken: String,
    ): PlaybackSessionResponseDto {
        return client.post("/api/v1/device/playback/session/$sessionId/complete") {
            header(HttpHeaders.Authorization, "Bearer $accessToken")
            contentType(ContentType.Application.Json)
            setBody(request)
        }.body()
    }
}
