package uz.mediagrid.tv.feature.command.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Mirrors `PlayVideoCommandPayload` in packages/command-contracts. */
@Serializable
data class PlayVideoPayloadDto(
    @SerialName("broadcastEventId") val broadcastEventId: String,
    @SerialName("videoId") val videoId: String,
    @SerialName("countdownSeconds") val countdownSeconds: Int = 5,
    @SerialName("serverTime") val serverTime: String,
)
