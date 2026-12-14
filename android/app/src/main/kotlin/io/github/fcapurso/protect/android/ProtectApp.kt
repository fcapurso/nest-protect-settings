package io.github.fcapurso.protect.android

import android.app.Application
import io.github.fcapurso.protect.core.ProtectClient
import io.github.fcapurso.protect.core.UrlConnectionTransport
import java.io.File

/** Builds the real client and credential store once, for the activity's view model. */
class ProtectApp : Application() {
    val credentialStore: CredentialStore by lazy {
        AesGcmCredentialStore(File(filesDir, "credential.bin"), ::keystoreKey)
    }

    fun newClient(): ProtectClient = ProtectClient(
        transport = UrlConnectionTransport(),
        authTransport = AuthTransport(),
        sessionPrefix = "android",
    )
}
