package io.github.fcapurso.protect.core

import java.io.File

/** Answers by matching the request URL. Every answer and serial here is made up. */
class FakeTransport : HttpTransport {
    class Route(val match: String, val reply: HttpReply)

    val routes = ArrayList<Route>()
    val requests = ArrayList<HttpRequest>()

    fun on(
        match: String,
        json: String,
        status: Int = 200,
        setCookies: List<String> = emptyList(),
        contentType: String = "application/json",
    ) {
        routes.add(Route(match, HttpReply(status, json, contentType, setCookies)))
    }

    override suspend fun send(request: HttpRequest): HttpReply {
        requests.add(request)
        val route = routes.firstOrNull { request.url.contains(it.match) }
            ?: throw ProtectError.Network("no fake route for ${request.url}")
        return route.reply
    }

    fun request(match: String): HttpRequest = requests.first { it.url.contains(match) }

    fun body(match: String): JsonValue = JsonValue.parse(request(match).bodyText)
}

object Sample {
    val signIn = SignIn.of(
        "https://accounts.google.com/o/oauth2/iframerpc?action=issueToken&client_id=fake",
        "SID=old; HSID=h; SSID=s",
    )

    val topaz = """
    {"object_key":"topaz.FAKESERIAL","object_revision":-12,"object_timestamp":1765560000000,
     "value":{"night_light_enable":true,"ntp_green_led_enable":false,"night_light_brightness":2,
     "ntp_green_led_brightness":2,"steam_detection_enable":true,"heads_up_enable":true,
     "device_locale":"nl_NL","where_id":"room-1","spoken_where_id":"room-1","structure_id":"home-1",
     "smoke_status":0,"co_status":0,"heat_status":0,"battery_health_state":0,"battery_level":4749,
     "software_version":"3.4rc6","model":"Topaz-2.33","replace_by_date_utc_secs":1900000000,
     "component_smoke_test_passed":true,"component_co_test_passed":true}}
    """.trimIndent()

    val where = """
    {"object_key":"where.home-1","object_revision":3,"object_timestamp":1765560000000,
     "value":{"wheres":[{"where_id":"room-2","name":"Kitchen"},{"where_id":"room-1","name":"Hallway"}]}}
    """.trimIndent()

    fun signedInTransport(): FakeTransport {
        val fake = FakeTransport()
        fake.on(
            "iframerpc", """{"access_token":"google-token","expires_in":3599}""",
            setCookies = listOf("SID=new; Domain=.google.com; Path=/", "HSID=; Max-Age=0"),
        )
        fake.on("issue_jwt", """{"jwt":"service-jwt"}""")
        fake.on("/session", """{"userid":"user-1","access_token":"nest-token","urls":{"transport_url":"https://transport.example"}}""")
        fake.on(
            "app_launch",
            """{"updated_buckets":[$topaz,$where],"service_urls":{"urls":{"transport_url":"https://transport2.example"}}}""",
        )
        fake.on("/v6/put", """{"objects":[{"object_key":"topaz.FAKESERIAL","object_revision":-11,"object_timestamp":1765563600000}]}""")
        return fake
    }
}

/** The shared test files, found from the Gradle project directory (kotlin/core). */
object Fixtures {
    private val folder = File("../../fixtures/core")

    fun read(name: String): JsonValue {
        val file = File(folder, "$name.json")
        check(file.isFile) { "missing shared test file ${file.absolutePath}" }
        return JsonValue.parse(file.readText())
    }
}
