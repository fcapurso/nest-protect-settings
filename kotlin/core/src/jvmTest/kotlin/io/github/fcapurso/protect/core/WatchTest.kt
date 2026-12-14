package io.github.fcapurso.protect.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

private fun alarm(fields: Map<String, JsonValue> = emptyMap()): SmokeAlarm {
    val value = LinkedHashMap<String, JsonValue>()
    value["smoke_status"] = JsonValue.number(0)
    value["co_status"] = JsonValue.number(0)
    value["heat_status"] = JsonValue.number(0)
    value["battery_health_state"] = JsonValue.number(0)
    value["component_smoke_test_passed"] = JsonValue.Bool(true)
    value["component_co_test_passed"] = JsonValue.Bool(true)
    value.putAll(fields)
    return SmokeAlarm(Bucket("topaz.FAKESERIAL", 1, 0, value))
}

class WatchTest {
    @Test
    fun healthOk() = assertEquals(AlarmHealth.Ok, AlarmHealth.of(alarm()))

    @Test
    fun batteryIsWarning() =
        assertEquals(AlarmHealth.Warning, AlarmHealth.of(alarm(mapOf("battery_health_state" to JsonValue.number(1)))))

    @Test
    fun failedSelfTestIsWarning() =
        assertEquals(AlarmHealth.Warning, AlarmHealth.of(alarm(mapOf("component_co_test_passed" to JsonValue.Bool(false)))))

    @Test
    fun smokeCoHeatAreAlarm() {
        for (key in listOf("smoke_status", "co_status", "heat_status")) {
            assertEquals(AlarmHealth.Alarm, AlarmHealth.of(alarm(mapOf(key to JsonValue.number(1)))), key)
        }
    }

    @Test
    fun alarmWinsOverWarning() {
        val both = alarm(mapOf("smoke_status" to JsonValue.number(2), "battery_health_state" to JsonValue.number(1)))
        assertEquals(AlarmHealth.Alarm, AlarmHealth.of(both))
    }

    @Test
    fun reasonsAndOrder() {
        val everything = alarm(
            mapOf(
                "heat_status" to JsonValue.number(1), "smoke_status" to JsonValue.number(1), "co_status" to JsonValue.number(1),
                "battery_health_state" to JsonValue.number(1),
                "component_co_test_passed" to JsonValue.Bool(false), "component_smoke_test_passed" to JsonValue.Bool(false),
            ),
        )
        assertEquals(
            listOf(
                "Smoke reported", "Carbon monoxide reported", "Heat reported",
                "The battery needs replacing", "Self test failed: co", "Self test failed: smoke",
            ),
            AlarmHealth.reasons(everything),
        )
        assertEquals(emptyList(), AlarmHealth.reasons(alarm()))
    }

    private val warning = ReadOutcome.Read(AlarmHealth.Warning, listOf("The battery needs replacing", "Self test failed: co"))
    private val alarmRead = ReadOutcome.Read(AlarmHealth.Alarm, listOf("Smoke reported"))
    private val okRead = ReadOutcome.Read(AlarmHealth.Ok, emptyList())
    private val failure = ReadOutcome.Failed("No answer")

    @Test
    fun warningNotifiesOnce() {
        val tracker = NoticeTracker()
        val notice = tracker.record(warning)
        assertEquals("Protect needs attention", notice?.title)
        assertEquals("The battery needs replacing. Self test failed: co", notice?.body)
        assertNull(tracker.record(warning))
    }

    @Test
    fun okThenWarningNotifiesAgain() {
        val tracker = NoticeTracker()
        tracker.record(warning)
        assertNull(tracker.record(okRead))
        assertNotNull(tracker.record(warning))
    }

    @Test
    fun warningToAlarmNotifies() {
        val tracker = NoticeTracker()
        tracker.record(warning)
        val notice = tracker.record(alarmRead)
        assertEquals("Protect reported an alarm", notice?.title)
        assertEquals("Smoke reported", notice?.body)
        assertNull(tracker.record(alarmRead))
    }

    @Test
    fun alarmToWarningIsSilent() {
        val tracker = NoticeTracker()
        tracker.record(alarmRead)
        assertNull(tracker.record(warning))
    }

    @Test
    fun oneFailureIsSilentTwoNotifyOnce() {
        val tracker = NoticeTracker()
        assertNull(tracker.record(failure))
        val notice = tracker.record(ReadOutcome.Failed("Still no answer"))
        assertEquals("Protect could not read the alarm", notice?.title)
        assertEquals("Still no answer", notice?.body)
        assertNull(tracker.record(failure))
    }

    @Test
    fun readThenTwoFailuresNotifiesAgain() {
        val tracker = NoticeTracker()
        tracker.record(failure)
        tracker.record(failure)
        assertNull(tracker.record(okRead))
        assertNull(tracker.record(failure))
        assertNotNull(tracker.record(failure))
    }

    @Test
    fun failureBetweenWarningsDoesNotRepeatTheWarning() {
        val tracker = NoticeTracker()
        tracker.record(warning)
        tracker.record(failure)
        assertNull(tracker.record(warning))
    }
}

class SelfTestTest {
    private fun alarmOf(fields: Map<String, Boolean>): SmokeAlarm =
        SmokeAlarm(Bucket("topaz.FAKE", 1, 0, fields.entries.associate { "component_${it.key}_test_passed" to JsonValue.Bool(it.value) }))

    @Test
    fun heatAndUltrasonicAreIgnored() {
        val tests = alarmOf(mapOf("smoke" to true, "co" to true, "heat" to false, "us" to false)).selfTests
        assertEquals(listOf("co", "smoke"), tests.map { it.part })
        assertEquals(true, tests.all { it.passed })
    }

    @Test
    fun aKnownPartThatFailsIsReported() {
        val tests = alarmOf(mapOf("smoke" to true, "speaker" to false)).selfTests
        assertEquals(listOf("speaker"), tests.filter { !it.passed }.map { it.part })
    }

    @Test
    fun allEightKnownPartsAreRead() {
        val fields = SmokeAlarm.selfTestParts.associateWith { true }.toMutableMap()
        fields["als"] = true
        fields["temp"] = true
        assertEquals(8, alarmOf(fields).selfTests.size)
    }
}
