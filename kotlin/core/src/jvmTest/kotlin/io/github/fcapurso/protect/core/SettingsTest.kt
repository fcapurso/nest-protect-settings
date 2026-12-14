package io.github.fcapurso.protect.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class SettingsTest {
    @Test
    fun everyChangeWritesOnlyAllowedFields() {
        val changes = listOf(
            SettingChange.Pathlight(true), SettingChange.NightlyPromise(false), SettingChange.SetBrightness(Brightness.High),
            SettingChange.SteamCheck(true), SettingChange.HeadsUp(false), SettingChange.SetLanguage(SpokenLanguage.EnglishUS),
            SettingChange.Room("room-1"),
        )
        for (change in changes) checkWritable(change.fields)
    }

    @Test
    fun fieldsMatchWhatTheOfficialAppSends() {
        assertEquals(
            mapOf("night_light_enable" to JsonValue.Bool(true), "night_light_continuous" to JsonValue.Bool(false)),
            SettingChange.Pathlight(true).fields,
        )
        assertEquals(
            mapOf("night_light_brightness" to JsonValue.Number(1.0), "ntp_green_led_brightness" to JsonValue.Number(1.0)),
            SettingChange.SetBrightness(Brightness.Low).fields,
        )
        assertEquals(mapOf("device_locale" to JsonValue.Str("en_US")), SettingChange.SetLanguage(SpokenLanguage.EnglishUS).fields)
        assertEquals(
            mapOf("where_id" to JsonValue.Str("r"), "spoken_where_id" to JsonValue.Str("r")),
            SettingChange.Room("r").fields,
        )
    }

    @Test
    fun riskyFieldsAreRefused() {
        for (field in listOf("software_version", "hushed_state", "smoke_status", "gesture_hush_enable", "auto_away")) {
            val error = assertFailsWith<ProtectError.FieldNotAllowed> { checkWritable(mapOf(field to JsonValue.Bool(true))) }
            assertEquals(ProtectError.FieldNotAllowed(field), error)
        }
    }

    @Test
    fun theFirstRefusedFieldInNameOrderIsNamed() {
        val error = assertFailsWith<ProtectError.FieldNotAllowed> {
            checkWritable(mapOf("zzz" to JsonValue.Null, "device_locale" to JsonValue.Null, "aaa" to JsonValue.Null))
        }
        assertEquals("aaa", error.field)
    }

    @Test
    fun labelsAreReadable() {
        assertEquals("Brightness medium", SettingChange.SetBrightness(Brightness.Medium).label)
        assertEquals("Heads-Up off", SettingChange.HeadsUp(false).label)
        assertEquals("Language Italiano", SettingChange.SetLanguage(SpokenLanguage.Italian).label)
    }
}

class CookieTest {
    private val now = 1_800_000_000L

    @Test
    fun mergeKeepsOrderUpdatesAndDeletes() {
        assertEquals("A=1; B=20; D=4", Cookies.merge("A=1; B=2; C=3", mapOf("B" to "20", "D" to "4"), setOf("C")))
    }

    @Test
    fun freshValueWinsOverDeletionInSameResponse() {
        val result = Cookies.collect(listOf("SID=; Max-Age=0; Domain=accounts.google.com", "SID=fresh; Domain=.google.com"), now)
        assertEquals(mapOf("SID" to "fresh"), result.updated)
        assertEquals(emptySet(), result.deleted)
    }

    @Test
    fun expiresInThePastDeletes() {
        val cookie = Cookies.parse("X=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Priority=HIGH", now)
        assertEquals(true, cookie?.deletes)
    }

    @Test
    fun httpDatesInTheThreeFormsAreRead() {
        assertEquals(0L, Cookies.httpDate("Thu, 01 Jan 1970 00:00:00 GMT"))
        assertEquals(0L, Cookies.httpDate("Thu, 01-Jan-1970 00:00:00 GMT"))
        assertEquals(0L, Cookies.httpDate("Thursday, 01-Jan-70 00:00:00 GMT"))
        assertEquals(1_800_000_000L, Cookies.httpDate("Fri, 15 Jan 2027 08:00:00 GMT"))
        assertEquals(null, Cookies.httpDate("tomorrow"))
    }
}
