package io.github.fcapurso.protect.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Mirrors BatteryTests.swift on the branch plan/clear-battery-level. */
class BatteryTest {
    private fun alarm(level: Int?, healthState: Int? = 0): SmokeAlarm {
        val value = LinkedHashMap<String, JsonValue>()
        if (level != null) value["battery_level"] = JsonValue.number(level)
        if (healthState != null) value["battery_health_state"] = JsonValue.number(healthState)
        return SmokeAlarm(Bucket("topaz.FAKE", 1, 0, value))
    }

    @Test
    fun percentFollowsTheCurve() {
        assertEquals(100, alarm(6000).batteryPercent)
        assertEquals(53, alarm(5000).batteryPercent)
        assertEquals(44, alarm(4900).batteryPercent)
        assertEquals(39, alarm(4749).batteryPercent)
        assertEquals(23, alarm(4600).batteryPercent)
        assertEquals(4, alarm(4300).batteryPercent)
        assertEquals(0, alarm(3500).batteryPercent)
    }

    @Test
    fun noPercentOutsideTheCurve() {
        assertNull(alarm(3000).batteryPercent)
        assertNull(alarm(6001).batteryPercent)
        assertNull(alarm(null).batteryPercent)
    }

    @Test
    fun summaryInWords() {
        assertEquals("Good, about 40% left", alarm(4749).batterySummary)
        assertEquals("Good, about 50% left", alarm(5000).batterySummary)
        assertEquals("Replace soon, under 10% left", alarm(4300, healthState = 1).batterySummary)
        assertEquals("Good", alarm(null).batterySummary)
        assertEquals("Unknown", alarm(null, healthState = null).batterySummary)
    }
}
