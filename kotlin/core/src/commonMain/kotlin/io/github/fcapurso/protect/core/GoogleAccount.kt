package io.github.fcapurso.protect.core

import kotlinx.serialization.Serializable
import kotlin.random.Random

// The master token sign-in follows ha-nest-protect and gpsoauth
// (https://github.com/simon-weber/gpsoauth), both MIT licence, see NOTICE.
// It is the way Android stays signed in to a Google account. The two
// signatures below are the public signing certificate hashes of Google Play
// services and of the Google Home app. They are not secrets: they are printed
// in gpsoauth, glocaltokens and ha-nest-protect, and every Android phone sends
// them. Filippo accepted them in the repository on 12 December 2026, as the
// one exception to the rule of no Google identifiers in the code.

/** A lasting sign-in to the Google account, as an Android device holds it. */
@Serializable
data class MasterToken(
    val email: String,
    val token: String,
    /** A random device id, made once and kept with the token. */
    val androidId: String,
) {
    companion object {
        fun newAndroidId(): String =
            (0 until 8).joinToString("") { Random.nextInt(256).toString(16).padStart(2, '0') }
    }
}

/** How the app signs in: the lasting master token, or the pasted browser values. */
@Serializable
sealed class Credential {
    @Serializable
    data class Master(val masterToken: MasterToken) : Credential()

    @Serializable
    data class Cookies(val signIn: SignIn) : Credential()

    val label: String
        get() = when (this) {
            is Master -> "Google account ${masterToken.email}"
            is Cookies -> "Pasted browser sign-in"
        }
}

object GoogleAccount {
    /**
     * Google's Android sign-in endpoint. It refuses TLS connections that offer ALPN,
     * so a transport for it must not offer any application protocol.
     */
    const val AUTH_URL = "https://android.clients.google.com/auth"

    /**
     * The page Android shows when a Google account is added. Signing in there
     * leaves a one-time oauth_token cookie on accounts.google.com.
     */
    const val EMBEDDED_SETUP_URL = "https://accounts.google.com/EmbeddedSetup"
    const val OAUTH_TOKEN_COOKIE = "oauth_token"

    internal const val PLAY_SERVICES_SIGNATURE = "38918a453d07199354f8b19af05ec6562ced5788"
    internal const val HOME_APP_PACKAGE = "com.google.android.apps.chromecast.app"
    internal const val HOME_APP_SIGNATURE = "24bb24c05e47e0aefa68a58a766179d9b613a600"
    internal const val NEST_SERVICE = "oauth2:https://www.googleapis.com/auth/nest-account"

    /** Credential errors: the token can no longer be used and the user must sign in again. */
    internal val credentialErrors: Set<String> = setOf(
        "BadAuthentication", "NeedsBrowser", "NotVerified", "TermsNotAgreed",
        "CaptchaRequired", "AccountDeleted", "AccountDisabled", "ServiceDisabled",
    )

    /** The form that swaps the one-time oauth_token for a master token. */
    fun exchangeForm(email: String, oauthToken: String, androidId: String): List<Pair<String, String>> = listOf(
        "accountType" to "HOSTED_OR_GOOGLE",
        "Email" to email,
        "has_permission" to "1",
        "add_account" to "1",
        "ACCESS_TOKEN" to "1",
        "Token" to oauthToken,
        "service" to "ac2dm",
        "source" to "android",
        "androidId" to androidId,
        "device_country" to "us",
        "operatorCountry" to "us",
        "lang" to "en",
        "sdk_version" to "17",
        "google_play_services_version" to "240913000",
        "client_sig" to PLAY_SERVICES_SIGNATURE,
        "callerSig" to PLAY_SERVICES_SIGNATURE,
        "droidguard_results" to "dummy123",
    )

    /** The form that turns the master token into a short-lived access token for the Nest service. */
    fun accessTokenForm(master: MasterToken): List<Pair<String, String>> = listOf(
        "accountType" to "HOSTED_OR_GOOGLE",
        "Email" to master.email,
        "has_permission" to "1",
        "EncryptedPasswd" to master.token,
        "service" to NEST_SERVICE,
        "source" to "android",
        "androidId" to master.androidId,
        "app" to HOME_APP_PACKAGE,
        "client_sig" to HOME_APP_SIGNATURE,
        "device_country" to "us",
        "operatorCountry" to "us",
        "lang" to "en",
        "sdk_version" to "17",
        "google_play_services_version" to "240913000",
    )

    fun encode(form: List<Pair<String, String>>): ByteArray = formEncode(form)

    /** The endpoint answers with key=value lines. */
    fun parse(data: ByteArray): Map<String, String> {
        val result = HashMap<String, String>()
        for (line in data.decodeToString().split("\n")) {
            val eq = line.indexOf('=')
            if (line.isEmpty() || eq < 0) continue
            result[line.substring(0, eq)] = line.substring(eq + 1).trim()
        }
        return result
    }

    fun request(form: List<Pair<String, String>>): HttpRequest = HttpRequest(
        url = AUTH_URL,
        method = "POST",
        headers = mapOf(
            "Accept-Encoding" to "identity",
            "Content-Type" to "application/x-www-form-urlencoded",
            "User-Agent" to "GoogleAuth/1.4",
        ),
        body = encode(form),
    )

    /** Swaps the one-time oauth_token from the sign-in page for a lasting master token. */
    suspend fun exchange(
        email: String,
        oauthToken: String,
        androidId: String = MasterToken.newAndroidId(),
        transport: HttpTransport,
    ): MasterToken {
        val reply = transport.send(request(exchangeForm(email, oauthToken, androidId)))
        val fields = parse(reply.body)
        val token = fields["Token"]
        if (!token.isNullOrEmpty()) return MasterToken(email, token, androidId)
        throw failure(fields, reply.status, "exchanging the sign-in for a lasting token")
    }

    /** A short-lived access token for the Nest service, from the master token. */
    suspend fun accessToken(master: MasterToken, transport: HttpTransport): String {
        val reply = transport.send(request(accessTokenForm(master)))
        val fields = parse(reply.body)
        val auth = fields["Auth"]
        if (!auth.isNullOrEmpty()) return auth
        throw failure(fields, reply.status, "getting an access token from the Google account")
    }

    internal fun failure(fields: Map<String, String>, status: Int, step: String): ProtectError {
        val error = fields["Error"]
        if (error != null) {
            if (error in credentialErrors) return ProtectError.SignInExpired(error)
            return ProtectError.Unexpected("Google answered $error while $step")
        }
        if (status == 429) return ProtectError.Throttled
        if (status == 403) return ProtectError.SignInExpired("403 while $step")
        return ProtectError.Service(status, step)
    }
}

/** Percent-encodes a form the way the service expects: ASCII letters, digits and `-._~` stay, every other byte of the UTF-8 text becomes %XX. */
internal fun formEncode(pairs: List<Pair<String, String>>): ByteArray {
    val hex = "0123456789ABCDEF"
    fun escape(text: String): String = buildString {
        for (byte in text.encodeToByteArray()) {
            val c = byte.toInt() and 0xFF
            val ch = c.toChar()
            if (c < 128 && (ch in 'a'..'z' || ch in 'A'..'Z' || ch in '0'..'9' || ch == '-' || ch == '.' || ch == '_' || ch == '~')) {
                append(ch)
            } else {
                append('%').append(hex[c shr 4]).append(hex[c and 15])
            }
        }
    }
    return pairs.joinToString("&") { (key, value) -> "$key=${escape(value)}" }.encodeToByteArray()
}
