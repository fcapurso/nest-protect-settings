package io.github.fcapurso.protect.core

import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Reads the test files in fixtures/core, which the Swift core's tests read too.
 * A change to what either core sends or reads fails the other core's tests until both agree.
 */
class SharedFixtureTest {
    private fun need(value: JsonValue?): JsonValue = assertNotNull(value)

    private fun change(json: JsonValue): SettingChange {
        val value = need(json["value"])
        return when (val kind = need(json["kind"]).stringValue) {
            "pathlight" -> SettingChange.Pathlight(value.boolValue!!)
            "nightlyPromise" -> SettingChange.NightlyPromise(value.boolValue!!)
            "brightness" -> SettingChange.SetBrightness(assertNotNull(Brightness.fromRaw(value.intValue!!)))
            "steamCheck" -> SettingChange.SteamCheck(value.boolValue!!)
            "headsUp" -> SettingChange.HeadsUp(value.boolValue!!)
            "language" -> SettingChange.SetLanguage(assertNotNull(SpokenLanguage.fromRaw(value.stringValue!!)))
            "room" -> SettingChange.Room(value.stringValue!!)
            else -> error("unknown kind $kind")
        }
    }

    @Test
    fun everySettingChangeWritesTheSharedFieldsAndLabel() {
        val entries = need(Fixtures.read("setting-changes")).arrayValue!!
        assertTrue(entries.size >= 16, "only ${entries.size} entries")
        for (entry in entries) {
            val built = change(need(entry["change"]))
            assertEquals(entry["fields"], JsonValue.Object(built.fields), built.label)
            assertEquals(entry["label"]?.stringValue, built.label)
            checkWritable(built.fields)
        }
    }

    @Test
    fun everySharedRefusedFieldIsRefused() {
        val fields = Fixtures.read("refused-fields").arrayValue!!.map { it.stringValue!! }
        assertTrue(fields.size >= 6)
        for (field in fields) {
            val error = assertFailsWith<ProtectError.FieldNotAllowed>(field) { checkWritable(mapOf(field to JsonValue.Bool(true))) }
            assertEquals(field, error.field)
        }
    }

    private fun strings(value: JsonValue?): Map<String, String> =
        need(value).objectValue!!.mapValues { it.value.stringValue!! }

    @Test
    fun cookieCases() {
        val cases = Fixtures.read("cookies")
        val now = cases["now"]!!.longValue!!

        for (item in cases["merge"]!!.arrayValue!!) {
            val deleted = item["deleted"]!!.arrayValue!!.map { it.stringValue!! }.toSet()
            assertEquals(item["expected"]!!.stringValue, Cookies.merge(item["original"]!!.stringValue!!, strings(item["updated"]), deleted))
        }
        for (item in cases["collect"]!!.arrayValue!!) {
            val headers = item["headers"]!!.arrayValue!!.map { it.stringValue!! }
            val result = Cookies.collect(headers, now)
            assertEquals(strings(item["updated"]), result.updated, "$headers")
            assertEquals(item["deleted"]!!.arrayValue!!.map { it.stringValue!! }.toSet(), result.deleted, "$headers")
        }
        for (item in cases["parse"]!!.arrayValue!!) {
            val header = item["header"]!!.stringValue!!
            val cookie = assertNotNull(Cookies.parse(header, now), header)
            assertEquals(item["name"]!!.stringValue, cookie.name, header)
            assertEquals(item["value"]!!.stringValue, cookie.value, header)
            assertEquals(item["deletes"]!!.boolValue, cookie.deletes, header)
        }
        for (header in cases["parseRefused"]!!.arrayValue!!.map { it.stringValue!! }) {
            assertNull(Cookies.parse(header, now), header)
        }
    }

    private fun pairs(value: JsonValue?): List<List<String>> =
        need(value).arrayValue!!.map { pair -> pair.arrayValue!!.map { it.stringValue!! } }

    @Test
    fun signInFormsAreSentInTheSharedOrder() {
        val forms = Fixtures.read("exchange-form")
        val exchange = forms["exchange"]!!
        assertEquals(
            pairs(exchange["form"]),
            GoogleAccount.exchangeForm(
                exchange["email"]!!.stringValue!!, exchange["oauthToken"]!!.stringValue!!, exchange["androidId"]!!.stringValue!!,
            ).map { listOf(it.first, it.second) },
        )
        val access = forms["accessToken"]!!
        val master = MasterToken(access["email"]!!.stringValue!!, access["token"]!!.stringValue!!, access["androidId"]!!.stringValue!!)
        assertEquals(pairs(access["form"]), GoogleAccount.accessTokenForm(master).map { listOf(it.first, it.second) })
    }

    @Test
    fun theSharedRecordsReadAsExpected() = runTest {
        val records = Fixtures.read("records")
        val expected = records["expected"]!!
        val fake = FakeTransport()
        fake.on("app_launch", records["answer"]!!.toJson())
        val loaded = ProtectClient(fake).load(Session("user-1", "nest-token", "https://transport.example"))
        val snapshot = loaded.snapshot

        assertEquals(expected["alarmCount"]!!.intValue, snapshot.alarms.size)
        val alarm = snapshot.alarms.first()
        assertEquals(expected["alarmId"]!!.stringValue, alarm.id)
        assertEquals(expected["revision"]!!.longValue, alarm.record.revision)
        assertEquals(expected["language"]!!.stringValue, alarm.languageCode)
        assertEquals(expected["brightness"]!!.intValue, alarm.brightness?.rawValue)
        assertEquals(expected["pathlight"]!!.boolValue, alarm.pathlight)
        assertEquals(expected["nightlyPromise"]!!.boolValue, alarm.nightlyPromise)
        assertEquals(expected["steamCheck"]!!.boolValue, alarm.steamCheck)
        assertEquals(expected["headsUp"]!!.boolValue, alarm.headsUp)
        assertEquals(expected["roomId"]!!.stringValue, alarm.roomId)
        assertEquals(expected["structureId"]!!.stringValue, alarm.structureId)
        assertEquals(expected["batteryHealthy"]!!.boolValue, alarm.batteryHealthy)
        assertEquals(expected["batteryLevel"]!!.intValue, alarm.batteryLevel)
        assertEquals(expected["allClear"]!!.boolValue, alarm.allClear)
        assertEquals(expected["model"]!!.stringValue, alarm.model)
        assertEquals(expected["softwareVersion"]!!.stringValue, alarm.softwareVersion)
        assertEquals(expected["replaceBySeconds"]!!.longValue, alarm.replaceBySeconds)
        assertEquals(
            expected["selfTests"]!!.arrayValue!!.map { listOf(it["part"]!!.stringValue!!, it["passed"]!!.boolValue!!) },
            alarm.selfTests.map { listOf(it.part, it.passed) },
        )
        assertEquals(
            expected["rooms"]!!.arrayValue!!.map { listOf(it["id"]!!.stringValue!!, it["name"]!!.stringValue!!) },
            snapshot.rooms(alarm.structureId).map { listOf(it.id, it.name) },
        )
        assertEquals(expected["transportUrl"]!!.stringValue, loaded.session.transportUrl)
    }

    @Test
    fun theSharedWriteSendsTheSharedMergeBody() = runTest {
        val shared = Fixtures.read("merge-body")
        val answers = shared["answers"]!!
        val fake = FakeTransport()
        fake.on("iframerpc", answers["iframerpc"]!!.toJson())
        fake.on("issue_jwt", answers["issue_jwt"]!!.toJson())
        fake.on("/session", answers["session"]!!.toJson())
        fake.on("app_launch", Fixtures.read("records")["answer"]!!.toJson())
        fake.on("/v6/put", answers["put"]!!.toJson())

        val client = ProtectClient(fake, nowMillis = { shared["nowMillis"]!!.longValue!! })
        val session = client.signIn(Sample.signIn)
        val loaded = client.load(session)
        val result = client.apply(change(shared["change"]!!), loaded.snapshot.alarms.first(), loaded.session)

        val expected = shared["request"]!!
        val put = fake.requests.last()
        assertEquals(expected["url"]!!.stringValue, put.url)
        assertEquals("POST", put.method)
        for ((name, value) in expected["headers"]!!.objectValue!!) {
            assertEquals(value.stringValue, put.header(name), name)
        }
        assertEquals(expected["body"], fake.body("/v6/put"))

        val wanted = shared["result"]!!
        assertEquals(wanted["key"]!!.stringValue, result.key)
        assertEquals(wanted["revision"]!!.longValue, result.revision)
        assertEquals(wanted["storedAtMillis"]!!.longValue, result.storedAtMillis)
    }
}
