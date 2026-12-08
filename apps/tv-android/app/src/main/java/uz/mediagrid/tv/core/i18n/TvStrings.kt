package uz.mediagrid.tv.core.i18n

import androidx.compose.runtime.staticCompositionLocalOf
import java.util.Locale
import uz.mediagrid.tv.core.result.AppError

enum class AppLanguage(val code: String, val label: String) {
    EN("en", "EN"),
    RU("ru", "RU"),
    UZ("uz", "UZ");

    companion object {
        fun fromCode(code: String?): AppLanguage? = entries.firstOrNull { it.code == code }

        /**
         * A ru/uz system locale is a deliberate viewer choice and wins; anything
         * else (including factory-default English) falls back to the
         * build-configured product default.
         */
        fun systemDefault(fallback: AppLanguage): AppLanguage =
            when (Locale.getDefault().language) {
                "ru" -> RU
                "uz" -> UZ
                else -> fallback
            }
    }
}

/** UI dictionary for the TV client. One instance per supported language. */
data class TvStrings(
    // Registration
    val notRegisteredTitle: String,
    val notRegisteredHint: String,
    val registerButton: String,
    val registeringLabel: String,
    val pendingEyebrow: String,
    val pendingTitle: String,
    val pendingHint: String,
    val retryButton: String,
    val failedEyebrow: String,
    // Home
    val deviceStatusEyebrow: String,
    val connectionProblemEyebrow: String,
    val refreshButton: String,
    val unregisterButton: String,
    val unregisterConfirmTitle: String,
    val unregisterConfirmBody: String,
    val cancelButton: String,
    val noDeviceInfo: String,
    val labelPlatform: String,
    val labelDeviceId: String,
    val labelConfigVersion: String,
    val labelDeviceUuid: String,
    val labelCredentialVersion: String,
    val labelConnection: String,
    val connectionConnected: String,
    val connectionConnecting: String,
    val connectionOffline: String,
    // Library
    val libraryEyebrow: String,
    val libraryEmpty: String,
    val libraryEmptyHint: String,
    // Player
    val playbackFailedEyebrow: String,
    val nowPlayingEyebrow: String,
    val newBroadcastEyebrow: String,
    val playerPlay: String,
    val playerPause: String,
    val playerRewind: String,
    val playerForward: String,
    val playerExit: String,
    // Errors
    val errorNetwork: String,
    val errorUnauthorized: String,
    val errorServer: String,
    val errorTimeout: String,
    val errorHttpTemplate: String,
    val errorUnknown: String,
    val errorInvalidBootstrap: String,
    val errorNotConfigured: String,
)

private val EnStrings = TvStrings(
    notRegisteredTitle = "This TV is not registered.",
    notRegisteredHint = "Press Register to connect it to your MediaGrid workspace.",
    registerButton = "Register Device",
    registeringLabel = "Registering device…",
    pendingEyebrow = "PENDING APPROVAL",
    pendingTitle = "This device is awaiting administrator approval.",
    pendingHint = "Approve it in MediaGrid Control, then press Retry.",
    retryButton = "Retry",
    failedEyebrow = "REGISTRATION FAILED",
    deviceStatusEyebrow = "DEVICE STATUS",
    connectionProblemEyebrow = "CONNECTION PROBLEM",
    refreshButton = "Refresh",
    unregisterButton = "Unregister",
    unregisterConfirmTitle = "Unregister this TV?",
    unregisterConfirmBody = "The device will be disconnected from MediaGrid and will need administrator approval to register again.",
    cancelButton = "Cancel",
    noDeviceInfo = "No device information available.",
    labelPlatform = "Platform",
    labelDeviceId = "Device ID",
    labelConfigVersion = "Config version",
    labelDeviceUuid = "Device UUID",
    labelCredentialVersion = "Credential version",
    labelConnection = "Command link",
    connectionConnected = "Connected",
    connectionConnecting = "Connecting…",
    connectionOffline = "Disconnected",
    libraryEyebrow = "VIDEO LIBRARY",
    libraryEmpty = "No videos have been published yet.",
    libraryEmptyHint = "Publish a video in MediaGrid Control and it will appear here.",
    playbackFailedEyebrow = "PLAYBACK ERROR",
    nowPlayingEyebrow = "NOW PLAYING",
    newBroadcastEyebrow = "NEW BROADCAST",
    playerPlay = "Play",
    playerPause = "Pause",
    playerRewind = "Back 10 seconds",
    playerForward = "Forward 10 seconds",
    playerExit = "Exit",
    errorNetwork = "Network error. Check your connection.",
    errorUnauthorized = "Session expired. Please re-register.",
    errorServer = "Server error. Please try again.",
    errorTimeout = "Request timed out.",
    errorHttpTemplate = "Server error ({status}).",
    errorUnknown = "An unexpected error occurred.",
    errorInvalidBootstrap = "Registration was rejected: this build has an invalid device credential.",
    errorNotConfigured = "This build is not configured for a MediaGrid server. Rebuild the app with mediagrid.properties in place.",
)

private val RuStrings = TvStrings(
    notRegisteredTitle = "Этот телевизор не зарегистрирован.",
    notRegisteredHint = "Нажмите «Регистрация», чтобы подключить его к MediaGrid.",
    registerButton = "Зарегистрировать",
    registeringLabel = "Регистрация устройства…",
    pendingEyebrow = "ОЖИДАЕТ ОДОБРЕНИЯ",
    pendingTitle = "Устройство ожидает одобрения администратора.",
    pendingHint = "Одобрите его в MediaGrid Control и нажмите «Повторить».",
    retryButton = "Повторить",
    failedEyebrow = "ОШИБКА РЕГИСТРАЦИИ",
    deviceStatusEyebrow = "СТАТУС УСТРОЙСТВА",
    connectionProblemEyebrow = "ПРОБЛЕМА СОЕДИНЕНИЯ",
    refreshButton = "Обновить",
    unregisterButton = "Отвязать",
    unregisterConfirmTitle = "Отвязать этот телевизор?",
    unregisterConfirmBody = "Устройство будет отключено от MediaGrid, и для повторной регистрации потребуется одобрение администратора.",
    cancelButton = "Отмена",
    noDeviceInfo = "Информация об устройстве недоступна.",
    labelPlatform = "Платформа",
    labelDeviceId = "ID устройства",
    labelConfigVersion = "Версия конфигурации",
    labelDeviceUuid = "UUID устройства",
    labelCredentialVersion = "Версия учётных данных",
    labelConnection = "Канал команд",
    connectionConnected = "Подключено",
    connectionConnecting = "Подключение…",
    connectionOffline = "Отключено",
    libraryEyebrow = "ВИДЕОТЕКА",
    libraryEmpty = "Пока не опубликовано ни одного видео.",
    libraryEmptyHint = "Опубликуйте видео в MediaGrid Control, и оно появится здесь.",
    playbackFailedEyebrow = "ОШИБКА ВОСПРОИЗВЕДЕНИЯ",
    nowPlayingEyebrow = "СЕЙЧАС ИГРАЕТ",
    newBroadcastEyebrow = "НОВАЯ ТРАНСЛЯЦИЯ",
    playerPlay = "Воспроизвести",
    playerPause = "Пауза",
    playerRewind = "Назад на 10 секунд",
    playerForward = "Вперёд на 10 секунд",
    playerExit = "Выход",
    errorNetwork = "Ошибка сети. Проверьте подключение.",
    errorUnauthorized = "Сессия истекла. Зарегистрируйте устройство заново.",
    errorServer = "Ошибка сервера. Попробуйте ещё раз.",
    errorTimeout = "Время ожидания запроса истекло.",
    errorHttpTemplate = "Ошибка сервера ({status}).",
    errorUnknown = "Произошла непредвиденная ошибка.",
    errorInvalidBootstrap = "Регистрация отклонена: в этой сборке недействительные учётные данные устройства.",
    errorNotConfigured = "Эта сборка не настроена для сервера MediaGrid. Пересоберите приложение с файлом mediagrid.properties.",
)

private val UzStrings = TvStrings(
    notRegisteredTitle = "Bu televizor roʻyxatdan oʻtmagan.",
    notRegisteredHint = "MediaGrid ish maydoniga ulash uchun «Roʻyxatdan oʻtish» tugmasini bosing.",
    registerButton = "Roʻyxatdan oʻtkazish",
    registeringLabel = "Qurilma roʻyxatdan oʻtkazilmoqda…",
    pendingEyebrow = "TASDIQ KUTILMOQDA",
    pendingTitle = "Qurilma administrator tasdigʻini kutmoqda.",
    pendingHint = "Uni MediaGrid Control’da tasdiqlang, soʻng «Qayta urinish»ni bosing.",
    retryButton = "Qayta urinish",
    failedEyebrow = "ROʻYXATDAN OʻTISH XATOSI",
    deviceStatusEyebrow = "QURILMA HOLATI",
    connectionProblemEyebrow = "ULANISH MUAMMOSI",
    refreshButton = "Yangilash",
    unregisterButton = "Uzish",
    unregisterConfirmTitle = "Bu televizor uzilsinmi?",
    unregisterConfirmBody = "Qurilma MediaGrid’dan uziladi va qayta roʻyxatdan oʻtish uchun administrator tasdigʻi talab qilinadi.",
    cancelButton = "Bekor qilish",
    noDeviceInfo = "Qurilma haqida maʼlumot mavjud emas.",
    labelPlatform = "Platforma",
    labelDeviceId = "Qurilma ID",
    labelConfigVersion = "Konfiguratsiya versiyasi",
    labelDeviceUuid = "Qurilma UUID",
    labelCredentialVersion = "Hisob maʼlumotlari versiyasi",
    labelConnection = "Buyruq kanali",
    connectionConnected = "Ulangan",
    connectionConnecting = "Ulanmoqda…",
    connectionOffline = "Uzilgan",
    libraryEyebrow = "VIDEOTEKA",
    libraryEmpty = "Hozircha hech qanday video eʼlon qilinmagan.",
    libraryEmptyHint = "MediaGrid Control’da video eʼlon qiling — u shu yerda paydo boʻladi.",
    playbackFailedEyebrow = "IJRO XATOSI",
    nowPlayingEyebrow = "IJRO ETILMOQDA",
    newBroadcastEyebrow = "YANGI TRANSLYATSIYA",
    playerPlay = "Ijro etish",
    playerPause = "Pauza",
    playerRewind = "10 soniya orqaga",
    playerForward = "10 soniya oldinga",
    playerExit = "Chiqish",
    errorNetwork = "Tarmoq xatosi. Ulanishni tekshiring.",
    errorUnauthorized = "Seans muddati tugadi. Qurilmani qayta roʻyxatdan oʻtkazing.",
    errorServer = "Server xatosi. Qayta urinib koʻring.",
    errorTimeout = "Soʻrov kutish vaqti tugadi.",
    errorHttpTemplate = "Server xatosi ({status}).",
    errorUnknown = "Kutilmagan xatolik yuz berdi.",
    errorInvalidBootstrap = "Roʻyxatdan oʻtish rad etildi: bu build’dagi qurilma hisob maʼlumotlari yaroqsiz.",
    errorNotConfigured = "Bu build MediaGrid serveri uchun sozlanmagan. Ilovani mediagrid.properties fayli bilan qayta yig‘ing.",
)

fun stringsFor(language: AppLanguage): TvStrings = when (language) {
    AppLanguage.EN -> EnStrings
    AppLanguage.RU -> RuStrings
    AppLanguage.UZ -> UzStrings
}

val LocalTvStrings = staticCompositionLocalOf { EnStrings }

val LocalAppLanguage = staticCompositionLocalOf { AppLanguage.EN }

val LocalOnLanguageChange = staticCompositionLocalOf<(AppLanguage) -> Unit> { {} }

/** Maps a domain error to a localized, user-facing message. */
fun TvStrings.messageFor(error: AppError): String = when (error) {
    AppError.Network -> errorNetwork
    AppError.Unauthorized -> errorUnauthorized
    AppError.Server -> errorServer
    AppError.Timeout -> errorTimeout
    AppError.NotConfigured -> errorNotConfigured
    is AppError.Http -> errorHttpTemplate.replace("{status}", error.statusCode.toString())
    is AppError.Validation -> error.message
    is AppError.Rejected -> when {
        error.errorCode == "DEVICE_INVALID_BOOTSTRAP_SECRET" -> errorInvalidBootstrap
        error.message != null -> error.message
        else -> errorHttpTemplate.replace("{status}", error.statusCode.toString())
    }

    is AppError.Unknown -> error.message ?: errorUnknown
}
