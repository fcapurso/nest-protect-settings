package io.github.fcapurso.protect.core

import kotlinx.serialization.Serializable
import kotlin.time.DurationUnit
import kotlin.time.ExperimentalTime
import kotlin.time.TimeSource

// The sign-in and session steps follow ha-nest-protect
// (https://github.com/iMicknl/ha-nest-protect, MIT licence, see NOTICE).
// No Google client ids, secrets or app signatures live in this code: the
// issue_token URL the user pastes in carries everything Google needs.

/** What the user pastes in once. The app keeps it in secure storage. */
@Serializable
data class SignIn(val issueTokenUrl: String, val cookies: String) {
    /** A quick check of the pasted values, before any network call. */
    val problem: String?
        get() {
            val url = parseUrl(issueTokenUrl)
            if (url == null || url.scheme != "https" || url.host != "accounts.google.com") {
                return "The issue_token URL should start with https://accounts.google.com"
            }
            if (!issueTokenUrl.contains("iframerpc")) return "The issue_token URL should be the iframerpc call"
            if (cookies.isEmpty() || !cookies.contains("=")) return "The cookies should be a list of name=value pairs"
            return null
        }

    companion object {
        /** Trims both values, as the pasted text often carries a newline. */
        fun of(issueTokenUrl: String, cookies: String) = SignIn(issueTokenUrl.trim(), cookies.trim())
    }
}

internal class ParsedUrl(val scheme: String, val host: String)

/** Just enough of a URL parser for the checks above. Null when the text is not an absolute URL. */
internal fun parseUrl(text: String): ParsedUrl? {
    if (text.isEmpty() || text.any { it.isWhitespace() || it.code < 32 }) return null
    val sep = text.indexOf("://")
    if (sep <= 0) return null
    val scheme = text.substring(0, sep).lowercase()
    val rest = text.substring(sep + 3)
    val authority = rest.takeWhile { it != '/' && it != '?' && it != '#' }
    val host = authority.substringAfterLast('@').substringBefore(':')
    if (host.isEmpty()) return null
    return ParsedUrl(scheme, host.lowercase())
}

/** An open session with the service. */
data class Session(val userId: String, val accessToken: String, val transportUrl: String)

/** One step of the "is the API still there" check. */
data class CheckStep(val name: String, val passed: Boolean, val detail: String, val seconds: Double) {
    val id: String get() = name
}

/** A read: the records, and the session with the transport host the service named. */
data class Loaded(val snapshot: Snapshot, val session: Session)

/**
 * Signs in, reads and writes, as the Swift ProtectClient does. [transport] carries the
 * calls to Google's sign-in page, the Nest auth proxy and the service. [authTransport]
 * carries only Google's Android sign-in endpoint, which needs a connection without
 * ALPN, and defaults to [transport]. [nowMillis] is the clock, in milliseconds since 1970.
 * [sessionPrefix] starts the label the service shows for a write session.
 */
class ProtectClient @OptIn(ExperimentalTime::class) constructor(
    private val transport: HttpTransport,
    private val authTransport: HttpTransport = transport,
    private val nowMillis: () -> Long = { kotlin.time.Clock.System.now().toEpochMilliseconds() },
    private val sessionPrefix: String = "macos",
) {
    /**
     * The cookie string after Google rotated some of its values.
     * The app saves it back to its secure storage so the next sign-in still works.
     */
    var rotatedCookies: String? = null
        private set

    /** A Google access token from either kind of sign-in. */
    suspend fun googleAccessToken(credential: Credential): String = when (credential) {
        is Credential.Master -> GoogleAccount.accessToken(credential.masterToken, authTransport)
        is Credential.Cookies -> googleAccessToken(credential.signIn)
    }

    /** Both sign-in steps in one, from either kind of sign-in. */
    suspend fun signIn(credential: Credential): Session =
        openSession(googleAccessToken(credential))

    /** Swaps the one-time token from the sign-in page for a lasting master token. */
    suspend fun exchange(email: String, oauthToken: String): MasterToken =
        GoogleAccount.exchange(email = email, oauthToken = oauthToken, transport = authTransport)

    // Sign in

    /** Turns the pasted sign-in into a Google access token. */
    suspend fun googleAccessToken(signIn: SignIn): String {
        if (parseUrl(signIn.issueTokenUrl) == null) throw ProtectError.SignInExpired("issue_token URL is not a URL")
        val request = HttpRequest(
            url = signIn.issueTokenUrl,
            headers = mapOf(
                "Sec-Fetch-Mode" to "cors",
                "User-Agent" to USER_AGENT,
                "X-Requested-With" to "XmlHttpRequest",
                "Referer" to "https://accounts.google.com/o/oauth2/iframe",
                "Cookie" to signIn.cookies,
            ),
        )
        val reply = transport.send(request)

        // Rotated values apply at once, even if this call then fails.
        // Deletions only count once the call succeeded.
        val collected = Cookies.collect(reply.setCookies, nowMillis() / 1000)
        var cookies = signIn.cookies
        if (collected.updated.isNotEmpty()) {
            cookies = Cookies.merge(cookies, collected.updated)
            rotatedCookies = cookies
        }

        if (reply.status == 429) throw ProtectError.Throttled
        if (reply.status >= 500 || reply.status == 408) {
            throw ProtectError.Service(reply.status, "getting a Google access token")
        }
        // Google shows an HTML page when it rate limits.
        val json = if (reply.contentType.contains("json")) tryDecode(reply.body) else null
        if (json == null) throw ProtectError.Throttled
        val error = json["error"]?.stringValue
        if (error != null) {
            val detail = json["detail"]?.stringValue
            throw ProtectError.SignInExpired(if (detail != null) "$error - $detail" else error)
        }
        val token = json["access_token"]?.stringValue ?: throw ProtectError.Unexpected("no access_token from Google")
        if (collected.deleted.isNotEmpty()) {
            rotatedCookies = Cookies.merge(cookies, emptyMap(), collected.deleted)
        }
        return token
    }

    /** Opens a session with the service, from a Google access token. */
    suspend fun openSession(googleAccessToken: String): Session {
        val jwtRequest = HttpRequest(
            url = JWT_URL,
            method = "POST",
            headers = mapOf(
                "Authorization" to "Bearer $googleAccessToken",
                "User-Agent" to USER_AGENT,
                "Referer" to SERVICE_HOST,
                "Content-Type" to "application/x-www-form-urlencoded",
            ),
            body = formEncode(
                listOf(
                    "embed_google_oauth_access_token" to "true",
                    "expire_after" to "3600s",
                    "google_oauth_access_token" to googleAccessToken,
                    "policy_id" to "authproxy-oauth-policy",
                ),
            ),
        )
        val jwtReply = transport.send(jwtRequest)
        checkStatus(jwtReply, "getting a service token")
        val jwt = decode(jwtReply.body)["jwt"]?.stringValue
            ?: throw ProtectError.Unexpected("no jwt in the service token answer")

        val sessionRequest = HttpRequest(
            url = "$SERVICE_HOST/session",
            headers = mapOf(
                "Authorization" to "Basic $jwt",
                "Cookie" to "G_ENABLED_IDPS=google; eu_cookie_accepted=1; cztoken=$jwt",
            ),
        )
        val sessionReply = transport.send(sessionRequest)
        checkStatus(sessionReply, "opening a session")
        val json = decode(sessionReply.body)
        if (json["error"] != null) throw ProtectError.Unexpected("the session answer holds an error")
        val userId = json["userid"]?.stringValue
        val accessToken = json["access_token"]?.stringValue
        val transportUrl = json["urls"]?.get("transport_url")?.stringValue
        if (userId == null || accessToken == null || transportUrl == null) {
            throw ProtectError.Unexpected("the session answer lacks userid, access_token or transport_url")
        }
        return Session(userId, accessToken, transportUrl)
    }

    /** Both sign-in steps in one. */
    suspend fun signIn(signIn: SignIn): Session = openSession(googleAccessToken(signIn))

    // Read

    /**
     * Reads every record of the account in one call. The returned session carries the
     * transport host the service named, which can change between sessions.
     */
    suspend fun load(session: Session): Loaded {
        val request = serviceRequest(
            url = "$SERVICE_HOST/api/0.1/user/${session.userId}/app_launch",
            session = session,
            method = "POST",
            body = JsonValue.obj(
                "known_bucket_types" to JsonValue.Array(BUCKET_TYPES.map { JsonValue.Str(it) }),
                "known_bucket_versions" to JsonValue.Array(emptyList()),
            ),
        )
        val reply = transport.send(request)
        checkStatus(reply, "reading the records")
        val json = decode(reply.body)
        if (json["error"] != null) throw ProtectError.Unexpected("the records answer holds an error")
        val list = json["updated_buckets"]?.arrayValue
            ?: throw ProtectError.Unexpected("no updated_buckets in the records answer")
        val newTransport = json["service_urls"]?.get("urls")?.get("transport_url")?.stringValue
        return Loaded(
            snapshot = Snapshot(list.mapNotNull { Bucket.fromJson(it) }, nowMillis()),
            session = if (newTransport != null) session.copy(transportUrl = newTransport) else session,
        )
    }

    // Write

    /**
     * Sends one setting change, the way the official app does: a MERGE of only
     * the changed fields, on top of the revision the app last read.
     */
    suspend fun apply(change: SettingChange, alarm: SmokeAlarm, session: Session): WriteResult {
        val fields = change.fields
        checkWritable(fields)
        if (alarm.record.type != "topaz") throw ProtectError.FieldNotAllowed(alarm.record.key)

        val millis = nowMillis()
        val request = serviceRequest(
            url = "${session.transportUrl}/v6/put",
            session = session,
            method = "POST",
            body = JsonValue.obj(
                "session" to JsonValue.Str("$sessionPrefix-${session.userId}-$millis"),
                "objects" to JsonValue.Array(
                    listOf(
                        JsonValue.obj(
                            "object_key" to JsonValue.Str(alarm.record.key),
                            "base_object_revision" to JsonValue.number(alarm.record.revision),
                            "op" to JsonValue.Str("MERGE"),
                            "value" to JsonValue.Object(fields),
                        ),
                    ),
                ),
            ),
        )
        val reply = transport.send(request)
        checkStatus(reply, "saving ${change.label}")
        val json = tryDecode(reply.body) ?: JsonValue.Null
        val mine = (json["objects"]?.arrayValue ?: emptyList()).firstOrNull { it["object_key"]?.stringValue == alarm.record.key }
        return WriteResult(
            key = alarm.record.key,
            revision = mine?.get("object_revision")?.longValue ?: alarm.record.revision,
            storedAtMillis = mine?.get("object_timestamp")?.doubleValue?.toLong() ?: millis,
        )
    }

    // Check

    /**
     * Runs each step once and says which still work. Reads only. It stops at the first
     * step that fails.
     */
    suspend fun check(credential: Credential): List<CheckStep> {
        val steps = ArrayList<CheckStep>()
        suspend fun <T> run(name: String, body: suspend () -> Pair<T, String>): T? {
            val start = TimeSource.Monotonic.markNow()
            return try {
                val (value, detail) = body()
                steps.add(CheckStep(name, true, detail, start.elapsedNow().toDouble(DurationUnit.SECONDS)))
                value
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                steps.add(CheckStep(name, false, e.message ?: e.toString(), start.elapsedNow().toDouble(DurationUnit.SECONDS)))
                null
            }
        }

        val token = run("Google sign-in") { googleAccessToken(credential) to "access token received" } ?: return steps
        val session = run("Service session") { openSession(token) to "session open" } ?: return steps
        run("Read records") {
            val loaded = load(session)
            val count = loaded.snapshot.alarms.size
            loaded to "$count smoke alarm${if (count == 1) "" else "s"} found"
        }
        return steps
    }

    /** The same check, for a pasted sign-in. */
    suspend fun check(signIn: SignIn): List<CheckStep> = check(Credential.Cookies(signIn))

    // Helpers

    private fun serviceRequest(url: String, session: Session, method: String, body: JsonValue): HttpRequest = HttpRequest(
        url = url,
        method = method,
        headers = mapOf(
            "Authorization" to "Basic ${session.accessToken}",
            "X-nl-user-id" to session.userId,
            "X-nl-protocol-version" to "1",
            "User-Agent" to USER_AGENT,
            "Content-Type" to "application/json",
        ),
        body = body.toJson().encodeToByteArray(),
    )

    private fun checkStatus(reply: HttpReply, step: String) {
        if (reply.status == 401 || reply.status == 403) throw ProtectError.SignInExpired("${reply.status} while $step")
        if (reply.status == 429) throw ProtectError.Throttled
        if (reply.status !in 200..299) throw ProtectError.Service(reply.status, step)
    }

    private fun tryDecode(data: ByteArray): JsonValue? =
        try {
            JsonValue.parse(data.decodeToString())
        } catch (e: Exception) {
            null
        }

    private fun decode(data: ByteArray): JsonValue =
        tryDecode(data) ?: throw ProtectError.Unexpected("the answer is not JSON")

    companion object {
        const val SERVICE_HOST = "https://home.nest.com"
        internal const val JWT_URL = "https://nestauthproxyservice-pa.googleapis.com/v1/issue_jwt"
        internal const val USER_AGENT =
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
        internal val BUCKET_TYPES = listOf("buckets", "structure", "topaz", "where", "safety", "user")
    }
}
