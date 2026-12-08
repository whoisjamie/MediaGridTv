package uz.mediagrid.tv

import android.app.Application
import org.koin.android.ext.koin.androidContext
import org.koin.core.context.startKoin
import uz.mediagrid.tv.core.di.appModule

class MediaGridApp : Application() {

    override fun onCreate() {
        super.onCreate()
        startKoin {
            androidContext(this@MediaGridApp)
            modules(appModule)
        }
    }
}
