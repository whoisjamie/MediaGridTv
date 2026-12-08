package uz.mediagrid.tv.feature.command.data

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class PendingCommandsResponseDto(
    @SerialName("data") val data: PendingCommandsDataDto,
)

@Serializable
data class PendingCommandsDataDto(
    @SerialName("commands") val commands: List<PublicCommandDto>,
)

@Serializable
data class PublicCommandDto(
    @SerialName("id") val id: String,
    @SerialName("commandType") val commandType: String,
    @SerialName("payload") val payload: Map<String, kotlinx.serialization.json.JsonElement>? = null,
    @SerialName("idempotencyKey") val idempotencyKey: String,
    @SerialName("priority") val priority: Int,
    @SerialName("expiresAt") val expiresAt: String,
    @SerialName("status") val status: String,
    @SerialName("createdAt") val createdAt: String,
)

@Serializable
data class CommandResultRequestDto(
    @SerialName("status") val status: String,
    @SerialName("result") val result: Map<String, kotlinx.serialization.json.JsonElement>? = null,
    @SerialName("error") val error: Map<String, kotlinx.serialization.json.JsonElement>? = null,
)

@Serializable
data class LatestBroadcastResponseDto(
    @SerialName("data") val data: LatestBroadcastDataDto,
)

@Serializable
data class LatestBroadcastDataDto(
    @SerialName("broadcast") val broadcast: BroadcastEventDto? = null,
)

@Serializable
data class BroadcastEventDto(
    @SerialName("id") val id: String,
    @SerialName("videoId") val videoId: String,
    @SerialName("triggerSource") val triggerSource: String,
    @SerialName("triggeredAt") val triggeredAt: String,
)

class CommandApi(
    private val client: HttpClient,
    private val tokenProvider: suspend () -> String?,
) {

    suspend fun getPendingCommands(): PendingCommandsResponseDto {
        val token = tokenProvider() ?: throw Exception("No access token")
        return client.get("/api/v1/device/commands/pending") {
            header(HttpHeaders.Authorization, "Bearer $token")
        }.body()
    }

    suspend fun ackCommand(commandId: String) {
        val token = tokenProvider() ?: return
        client.post("/api/v1/device/commands/$commandId/ack") {
            header(HttpHeaders.Authorization, "Bearer $token")
        }
    }

    suspend fun postCommandResult(commandId: String, result: CommandResultRequestDto) {
        val token = tokenProvider() ?: throw Exception("No access token")
        client.post("/api/v1/device/commands/$commandId/result") {
            header(HttpHeaders.Authorization, "Bearer $token")
            contentType(ContentType.Application.Json)
            setBody(result)
        }
    }

    suspend fun getLatestBroadcast(): LatestBroadcastResponseDto {
        val token = tokenProvider() ?: throw Exception("No access token")
        return client.get("/api/v1/device/broadcasts/latest") {
            header(HttpHeaders.Authorization, "Bearer $token")
        }.body()
    }
}
