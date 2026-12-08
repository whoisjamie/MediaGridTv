package uz.mediagrid.tv.feature.command.data

import android.util.Log
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.webSocketSession
import io.ktor.websocket.Frame
import io.ktor.websocket.WebSocketSession
import io.ktor.websocket.close
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.channels.consumeEach
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import uz.mediagrid.tv.core.datastore.DeviceDataStore
import uz.mediagrid.tv.core.result.AppResult
import uz.mediagrid.tv.feature.command.data.dto.PlayVideoPayloadDto
import uz.mediagrid.tv.feature.command.domain.model.ActivePlayback
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository

enum class AgentConnectionState { IDLE, CONNECTING, CONNECTED, DISCONNECTED }

/**
 * Long-lived device agent: keeps the command WebSocket alive, reconciles missed
 * commands over REST after every (re)connect, and turns PLAY_VIDEO / STOP
 * commands into [ActivePlayback] state that drives navigation into the player.
 *
 * A device that reconnects after being offline also checks for the most
 * recently broadcast video (checkForMissedBroadcast) so it catches up
 * immediately, without waiting for the next live broadcast.
 */
class DeviceCommandAgent(
    private val client: HttpClient,
    private val commandApi: CommandApi,
    private val credentialRepository: DeviceCredentialRepository,
    private val dataStore: DeviceDataStore,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _connectionState = MutableStateFlow(AgentConnectionState.IDLE)
    val connectionState = _connectionState.asStateFlow()

    private val _activePlayback = MutableStateFlow<ActivePlayback?>(null)
    val activePlayback = _activePlayback.asStateFlow()

    private var session: WebSocketSession? = null
    private var connectionJob: Job? = null
    private var pingJob: Job? = null
    private var webSocketUrl: String = ""
    private var reconnectAttempt = 0

    /** Idempotent; safe to call again on every Home screen refresh. */
    fun start(webSocketUrl: String) {
        if (connectionJob?.isActive == true && this.webSocketUrl == webSocketUrl) {
            return
        }
        this.webSocketUrl = webSocketUrl
        reconnectAttempt = 0
        connect()
    }

    fun stop() {
        webSocketUrl = ""
        scope.coroutineContext.cancelChildren()
        connectionJob = null
        pingJob = null
        scope.launch {
            runCatching { session?.close() }
            session = null
        }
        _connectionState.value = AgentConnectionState.IDLE
        _activePlayback.value = null
    }

    /** Called by the player when it has nothing left to play or the viewer dismissed it. */
    fun clearPlayback() {
        _activePlayback.value = null
    }

    /** Viewer-initiated playback from the home library; no command or broadcast involved. */
    fun startLocalPlayback(videoId: String, title: String? = null) {
        _activePlayback.value = ActivePlayback(
            commandId = null,
            broadcastEventId = null,
            videoId = videoId,
            isCountdownRequired = false,
            allowDismiss = true,
            title = title,
        )
    }

    private fun connect() {
        connectionJob?.cancel()
        pingJob?.cancel()
        _connectionState.value = AgentConnectionState.CONNECTING

        connectionJob = scope.launch {
            try {
                val credentials = credentialRepository.ensureAuthenticated()
                val accessToken = (credentials as? AppResult.Success)?.data?.accessToken
                if (accessToken == null) {
                    scheduleReconnect()
                    return@launch
                }

                val wsSession = client.webSocketSession(webSocketUrl)
                session = wsSession

                val authenticate = buildJsonObject {
                    put("type", "AUTHENTICATE")
                    put("accessToken", accessToken)
                }
                wsSession.send(Frame.Text(authenticate.toString()))

                wsSession.incoming.consumeEach { frame ->
                    if (frame is Frame.Text) {
                        handleServerMessage(frame.data.decodeToString())
                    }
                }

                // Incoming channel completed: server closed the socket.
                throw IllegalStateException("WebSocket closed by server")
            } catch (e: Exception) {
                if (isActive) {
                    Log.w(TAG, "Command socket dropped: ${e.message}")
                    _connectionState.value = AgentConnectionState.DISCONNECTED
                    pingJob?.cancel()
                    scheduleReconnect()
                }
            }
        }
    }

    private suspend fun handleServerMessage(text: String) {
        val message = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return

        when (message["type"]?.jsonPrimitive?.content) {
            "AUTHENTICATED" -> {
                _connectionState.value = AgentConnectionState.CONNECTED
                reconnectAttempt = 0
                startPinging()
                reconcilePendingCommands()
                checkForMissedBroadcast()
            }

            "DEVICE_COMMAND" -> {
                val command = runCatching {
                    json.decodeFromJsonElement<PublicCommandDto>(message.getValue("command"))
                }.getOrNull()
                if (command != null) {
                    executeCommand(command)
                }
            }
        }
    }

    private suspend fun reconcilePendingCommands() {
        val commands = runCatching { commandApi.getPendingCommands().data.commands }
            .getOrElse { e ->
                Log.w(TAG, "Pending command reconciliation failed: ${e.message}")
                return
            }

        // Oldest first so the newest PLAY_VIDEO ends up as the active one.
        for (command in commands.sortedBy { it.createdAt }) {
            executeCommand(command)
        }
    }

    /**
     * Runs on every successful (re)connection, cold start included (the first
     * AUTHENTICATED message covers that). If the device missed a broadcast
     * while offline, it plays it immediately with no countdown.
     */
    private suspend fun checkForMissedBroadcast() {
        val broadcast = runCatching { commandApi.getLatestBroadcast().data.broadcast }
            .getOrElse { e ->
                Log.w(TAG, "Missed-broadcast check failed: ${e.message}")
                return
            } ?: return

        val lastSeenId = dataStore.getLastSeenBroadcastEventId()
        if (lastSeenId == broadcast.id) return

        dataStore.saveLastSeenBroadcastEventId(broadcast.id)
        _activePlayback.value = ActivePlayback(
            commandId = null,
            broadcastEventId = broadcast.id,
            videoId = broadcast.videoId,
            isCountdownRequired = false,
            allowDismiss = false,
        )
    }

    private suspend fun executeCommand(command: PublicCommandDto) {
        runCatching { commandApi.ackCommand(command.id) }

        when (command.commandType) {
            "PLAY_VIDEO" -> {
                val payload = decodePayload<PlayVideoPayloadDto>(command.payload)
                if (payload == null) {
                    reportResult(command.id, succeeded = false, message = "Invalid payload")
                    return
                }

                val lastSeenId = dataStore.getLastSeenBroadcastEventId()
                if (lastSeenId == payload.broadcastEventId) {
                    reportResult(command.id, succeeded = true, message = "Duplicate broadcast")
                    return
                }

                dataStore.saveLastSeenBroadcastEventId(payload.broadcastEventId)
                _activePlayback.value = ActivePlayback(
                    commandId = command.id,
                    broadcastEventId = payload.broadcastEventId,
                    videoId = payload.videoId,
                    isCountdownRequired = payload.countdownSeconds > 0,
                    allowDismiss = false,
                )
                reportResult(command.id, succeeded = true)
            }

            "STOP" -> {
                _activePlayback.value = null
                reportResult(command.id, succeeded = true)
            }

            else -> {
                Log.w(TAG, "Unsupported command type: ${command.commandType}")
                reportResult(
                    command.id,
                    succeeded = false,
                    message = "Unsupported command type: ${command.commandType}",
                )
            }
        }
    }

    private inline fun <reified T> decodePayload(
        payload: Map<String, kotlinx.serialization.json.JsonElement>?,
    ): T? {
        if (payload == null) return null
        return runCatching { json.decodeFromJsonElement<T>(JsonObject(payload)) }.getOrNull()
    }

    private suspend fun reportResult(commandId: String, succeeded: Boolean, message: String? = null) {
        runCatching {
            commandApi.postCommandResult(
                commandId,
                CommandResultRequestDto(
                    status = if (succeeded) "SUCCEEDED" else "FAILED",
                    error = message?.let {
                        mapOf("message" to kotlinx.serialization.json.JsonPrimitive(it))
                    },
                ),
            )
        }
    }

    private fun startPinging() {
        pingJob?.cancel()
        pingJob = scope.launch {
            while (isActive) {
                delay(PING_INTERVAL_MS)
                runCatching { session?.send(Frame.Text("""{"type":"PING"}""")) }
            }
        }
    }

    private fun scheduleReconnect() {
        if (webSocketUrl.isEmpty()) return

        reconnectAttempt++
        val delayMs = minOf(1000L * (1L shl minOf(reconnectAttempt, 5)), MAX_RECONNECT_DELAY_MS)
        connectionJob = scope.launch {
            delay(delayMs)
            if (webSocketUrl.isNotEmpty()) {
                connect()
            }
        }
    }

    private companion object {
        const val TAG = "DeviceCommandAgent"
        const val PING_INTERVAL_MS = 25_000L
        const val MAX_RECONNECT_DELAY_MS = 30_000L
    }
}
