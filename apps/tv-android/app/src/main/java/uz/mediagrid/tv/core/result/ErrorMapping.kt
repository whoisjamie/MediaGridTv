package uz.mediagrid.tv.core.result

import android.util.Log
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.serialization.ContentConvertException
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import kotlinx.serialization.SerializationException
import uz.mediagrid.tv.core.network.ApiHttpException

private const val TAG = "MediaGridError"

/**
 * Maps transport-level exceptions to typed [AppError]s so the UI can show a
 * localized message. The raw exception text never reaches the screen — it is
 * logged here instead.
 */
fun Throwable.toAppError(): AppError {
    Log.w(TAG, "Request failed: ${this::class.simpleName}: $message")

    return when (this) {
        is ApiHttpException -> when (statusCode) {
            401, 403 -> AppError.Unauthorized
            else -> AppError.Server
        }
        is HttpRequestTimeoutException, is SocketTimeoutException -> AppError.Timeout
        is ConnectException, is UnknownHostException -> AppError.Network
        is IOException -> AppError.Network
        is SerializationException, is ContentConvertException -> AppError.Server
        else -> AppError.Unknown()
    }
}
