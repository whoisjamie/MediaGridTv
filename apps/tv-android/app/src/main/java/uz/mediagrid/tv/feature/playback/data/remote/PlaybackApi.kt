package uz.mediagrid.tv.feature.playback.data.remote

import io.ktor.client.HttpClient
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.http.HttpHeaders
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import uz.mediagrid.tv.core.network.bodyOrApiError

@Serializable
data class PlaybackTokenResponseDto(
    @SerialName("data") val data: PlaybackTokenDataDto,
)

@Serializable
data class PlaybackTokenDataDto(
    @SerialName("playback") val playback: PlaybackAuthorizationDto,
)

@Serializable
data class PlaybackAuthorizationDto(
    @SerialName("videoId") val videoId: String,
    @SerialName("manifestUrl") val manifestUrl: String,
    @SerialName("thumbnailUrl") val thumbnailUrl: String? = null,
    @SerialName("expiresAt") val expiresAt: String,
    @SerialName("renditions") val renditions: List<RenditionDto> = emptyList(),
)

@Serializable
data class RenditionDto(
    @SerialName("resolution") val resolution: String,
    @SerialName("width") val width: Double,
    @SerialName("height") val height: Double,
    @SerialName("bitrate") val bitrate: Double,
    @SerialName("videoCodec") val videoCodec: String,
    @SerialName("audioCodec") val audioCodec: String,
)

class PlaybackApi(
    private val client: HttpClient,
) {

    suspend fun getPlaybackToken(
        videoId: String,
        accessToken: String,
    ): PlaybackTokenResponseDto {
        return client.post("/api/v1/device/videos/$videoId/playback-token") {
            header(HttpHeaders.Authorization, "Bearer $accessToken")
        }.bodyOrApiError()
    }
}
