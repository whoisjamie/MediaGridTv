package uz.mediagrid.tv.core.datastore

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

private val Context.store: DataStore<Preferences> by preferencesDataStore(name = "device_prefs")

class DeviceDataStore(private val context: Context) {

    private val json = Json { ignoreUnknownKeys = true }

    private companion object {
        val KEY_CREDENTIALS_JSON = stringPreferencesKey("device_credentials")
        val KEY_DEVICE_UUID = stringPreferencesKey("device_uuid")
        val KEY_LANGUAGE = stringPreferencesKey("ui_language")
        val KEY_LAST_SEEN_BROADCAST_EVENT_ID = stringPreferencesKey("last_seen_broadcast_event_id")
    }

    val languageCodeFlow: Flow<String?> = context.store.data.map { prefs ->
        prefs[KEY_LANGUAGE]
    }

    suspend fun saveLanguageCode(code: String) {
        context.store.edit { prefs ->
            prefs[KEY_LANGUAGE] = code
        }
    }

    val credentialsJsonFlow: Flow<String?> = context.store.data.map { prefs ->
        prefs[KEY_CREDENTIALS_JSON]
    }

    val deviceUuidFlow: Flow<String?> = context.store.data.map { prefs ->
        prefs[KEY_DEVICE_UUID]
    }

    suspend fun getCredentialsJson(): String? {
        return context.store.data.first()[KEY_CREDENTIALS_JSON]
    }

    suspend fun saveCredentialsJson(jsonValue: String) {
        context.store.edit { prefs ->
            prefs[KEY_CREDENTIALS_JSON] = jsonValue
        }
    }

    suspend fun getDeviceUuid(): String? {
        return context.store.data.first()[KEY_DEVICE_UUID]
    }

    suspend fun saveDeviceUuid(uuid: String) {
        context.store.edit { prefs ->
            prefs[KEY_DEVICE_UUID] = uuid
        }
    }

    suspend fun getLastSeenBroadcastEventId(): String? {
        return context.store.data.first()[KEY_LAST_SEEN_BROADCAST_EVENT_ID]
    }

    suspend fun saveLastSeenBroadcastEventId(broadcastEventId: String) {
        context.store.edit { prefs ->
            prefs[KEY_LAST_SEEN_BROADCAST_EVENT_ID] = broadcastEventId
        }
    }

    suspend fun clearAll() {
        context.store.edit { prefs ->
            prefs.clear()
        }
    }

    fun <T> storeObject(key: String, value: T, serializer: (T) -> String): suspend (T) -> Unit = { v ->
        context.store.edit { prefs ->
            prefs[stringPreferencesKey(key)] = serializer(v)
        }
    }
}
