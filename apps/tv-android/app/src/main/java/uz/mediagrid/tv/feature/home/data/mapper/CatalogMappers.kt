package uz.mediagrid.tv.feature.home.data.mapper

import uz.mediagrid.tv.feature.home.data.remote.DeviceVideoDto
import uz.mediagrid.tv.feature.home.domain.model.CatalogVideo

/** Thumbnail URLs arrive server-relative; the TV needs them absolute. */
fun DeviceVideoDto.toDomain(apiBaseUrl: String): CatalogVideo = CatalogVideo(
    id = id,
    titleUz = titleUz,
    titleRu = titleRu,
    titleEn = titleEn,
    durationMs = durationMs,
    thumbnailUrl = thumbnailUrl?.let { apiBaseUrl + it },
)
