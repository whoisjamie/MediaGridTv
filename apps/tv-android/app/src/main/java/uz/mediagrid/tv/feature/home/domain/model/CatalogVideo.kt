package uz.mediagrid.tv.feature.home.domain.model

import uz.mediagrid.tv.core.i18n.AppLanguage

/** A published video the device may play, as shown in the home library. */
data class CatalogVideo(
    val id: String,
    val titleUz: String?,
    val titleRu: String?,
    val titleEn: String,
    val durationMs: Long?,
    val thumbnailUrl: String?,
) {
    fun titleFor(language: AppLanguage): String = when (language) {
        AppLanguage.UZ -> titleUz ?: titleEn
        AppLanguage.RU -> titleRu ?: titleEn
        AppLanguage.EN -> titleEn
    }
}
