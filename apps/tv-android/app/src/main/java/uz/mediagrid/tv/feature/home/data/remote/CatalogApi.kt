package uz.mediagrid.tv.feature.home.data.remote

import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.http.HttpHeaders
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import uz.mediagrid.tv.core.network.bodyOrApiError

@Serializable
data class DeviceVideoListResponseDto(
    @SerialName("data") val data: DeviceVideoListDataDto,
)

@Serializable
data class DeviceVideoListDataDto(
    @SerialName("videos") val videos: List<DeviceVideoDto>,
)

@Serializable
data class DeviceVideoDto(
    @SerialName("id") val id: String,
    @SerialName("titleUz") val titleUz: String? = null,
    @SerialName("titleRu") val titleRu: String? = null,
    @SerialName("titleEn") val titleEn: String,
    @SerialName("durationMs") val durationMs: Long? = null,
    @SerialName("publishedAt") val publishedAt: String? = null,
    @SerialName("thumbnailUrl") val thumbnailUrl: String? = null,
)

class CatalogApi(private val client: HttpClient) {

    suspend fun getVideos(accessToken: String): DeviceVideoListResponseDto {
        return client.get("/api/v1/device/videos") {
            header(HttpHeaders.Authorization, "Bearer $accessToken")
        }.bodyOrApiError()
    }
}
