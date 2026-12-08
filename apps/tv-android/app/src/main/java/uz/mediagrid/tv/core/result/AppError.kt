package uz.mediagrid.tv.core.result

sealed interface AppError {
    data object Network : AppError
    data object Unauthorized : AppError
    data object Server : AppError
    data object Timeout : AppError
    data object NotConfigured : AppError
    data class Http(val statusCode: Int, val body: String? = null) : AppError
    data class Validation(val message: String) : AppError
    data class Rejected(val statusCode: Int, val errorCode: String?, val message: String?) :
        AppError
    data class Unknown(val message: String? = null) : AppError

    val userMessage: String
        get() = when (this) {
            Network -> "Network error. Check your connection."
            Unauthorized -> "Session expired. Please re-register."
            Server -> "Server error. Please try again."
            Timeout -> "Request timed out."
            NotConfigured -> "This build is not configured for a MediaGrid server."
            is Http -> "Server error ($statusCode)."
            is Validation -> message
            is Rejected -> message ?: "Request rejected ($statusCode)."
            is Unknown -> message ?: "An unexpected error occurred."
        }
}
