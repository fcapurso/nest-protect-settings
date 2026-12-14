package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.Bucket
import io.github.fcapurso.protect.core.Snapshot
import org.junit.Test
import java.time.ZoneId
import java.util.Locale
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class StatusRowsTest {
    private val dates = DateTexts(Locale.US, ZoneId.of("UTC"))

    private fun alarm() = Snapshot(
        Fixtures.read("records")["answer"]!!["updated_buckets"]!!.arrayValue!!.mapNotNull { Bucket.fromJson(it) },
        0,
    ).alarms.single()

    private fun rows() = statusRows(alarm(), "Hallway", dates).associate { it.title to it.value }

    @Test fun theRowsAreTheMacsRowsInOrder() {
        assertEquals(
            listOf("Alarms", "Room", "Battery", "Replace by", "Model", "Firmware", "Self tests", "Server record saved"),
            statusRows(alarm(), "Hallway", dates).map { it.title },
        )
    }

    @Test fun textsFollowTheMadeUpRecord() {
        val rows = rows()
        assertEquals("All clear", rows["Alarms"])
        assertEquals("Hallway", rows["Room"])
        assertEquals("Good, about 40% left", rows["Battery"])
        assertEquals("Mar 17, 2030", rows["Replace by"])
        assertEquals("Topaz-2.33", rows["Model"])
        assertEquals("3.4rc6", rows["Firmware"])
        assertEquals("All 2 passed", rows["Self tests"])
        assertTrue(rows["Server record saved"]!!.startsWith("Dec 12, 2025"), rows["Server record saved"])
    }

    @Test fun anUnknownRoomReadsUnknown() {
        assertEquals("Unknown", statusRows(alarm(), null, dates).first { it.title == "Room" }.value)
    }

    @Test fun aFailedPartIsNamed() {
        val record = alarm().record
        val failing = alarm().copy(record = record.copy(value = record.value + ("component_co_test_passed" to io.github.fcapurso.protect.core.JsonValue.Bool(false))))
        assertEquals("Failed: co", statusRows(failing, "Hallway", dates).first { it.title == "Self tests" }.value)
    }

    @Test fun smokeIsReported() {
        val record = alarm().record
        val smoky = alarm().copy(record = record.copy(value = record.value + ("smoke_status" to io.github.fcapurso.protect.core.JsonValue.number(2))))
        assertEquals("Smoke, CO or heat reported", statusRows(smoky, "Hallway", dates).first { it.title == "Alarms" }.value)
    }

    @Test fun theOneTimeTokenIsFoundInTheCookieString() {
        assertEquals("tok", oauthTokenFrom("SID=a; oauth_token=tok; HSID=b"))
        assertEquals(null, oauthTokenFrom("SID=a; HSID=b"))
        assertEquals(null, oauthTokenFrom("oauth_token="))
        assertEquals(null, oauthTokenFrom(null))
        assertEquals(null, oauthTokenFrom("not_oauth_token=x"))
    }
}
