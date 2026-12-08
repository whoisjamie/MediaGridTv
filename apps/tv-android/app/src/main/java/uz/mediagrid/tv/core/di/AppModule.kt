package uz.mediagrid.tv.core.di

import org.koin.android.ext.koin.androidContext
import org.koin.dsl.module
import uz.mediagrid.tv.core.datastore.DeviceDataStore
import uz.mediagrid.tv.core.network.DeviceHttpClient
import uz.mediagrid.tv.feature.analytics.data.remote.AnalyticsApi
import uz.mediagrid.tv.feature.command.data.CommandApi
import uz.mediagrid.tv.feature.command.data.DeviceCommandAgent
import uz.mediagrid.tv.feature.home.data.remote.CatalogApi
import uz.mediagrid.tv.feature.home.presentation.HomeViewModel
import uz.mediagrid.tv.feature.playback.data.remote.PlaybackApi
import uz.mediagrid.tv.feature.playback.presentation.PlayerViewModel
import uz.mediagrid.tv.feature.registration.data.remote.RegistrationApi
import uz.mediagrid.tv.feature.registration.data.repository.DeviceCredentialRepositoryImpl
import uz.mediagrid.tv.feature.registration.domain.repository.DeviceCredentialRepository
import uz.mediagrid.tv.feature.registration.presentation.RegistrationViewModel

val appModule = module {

    // Core
    single { DeviceDataStore(androidContext()) }

    single<io.ktor.client.HttpClient> {
        DeviceHttpClient.create(
            apiBaseUrl = uz.mediagrid.tv.BuildConfig.DEFAULT_API_BASE_URL,
            tokenProvider = { get<DeviceCredentialRepository>().getAccessTokenOrNull() }
        )
    }

    // Data layer
    single { RegistrationApi(get()) }
    single { CommandApi(get(), { get<DeviceCredentialRepository>().getAccessTokenOrNull() }) }
    single { AnalyticsApi(get()) }
    single { PlaybackApi(get()) }
    single { CatalogApi(get()) }

    // Repositories
    single<DeviceCredentialRepository> {
        DeviceCredentialRepositoryImpl(
            datastore = get(),
            registrationApi = get(),
            context = androidContext(),
            bootstrapSecret = uz.mediagrid.tv.BuildConfig.DEVICE_BOOTSTRAP_SECRET,
        )
    }

    // Device command agent (long-lived; owns the command WebSocket)
    single {
        DeviceCommandAgent(
            client = get(),
            commandApi = get(),
            credentialRepository = get(),
            dataStore = get(),
        )
    }

    // ViewModels
    factory { RegistrationViewModel(get()) }
    factory { HomeViewModel(get(), get(), get()) }
    factory {
        PlayerViewModel(
            agent = get(),
            playbackApi = get(),
            analyticsApi = get(),
            credentialRepository = get(),
        )
    }
}
