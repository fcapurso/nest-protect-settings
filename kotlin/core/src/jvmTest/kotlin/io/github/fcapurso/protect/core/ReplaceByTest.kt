package io.github.fcapurso.protect.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Mirrors ReplaceByTests.swift on the branch plan/replace-by-reminder. */
class ReplaceByTest {
    private val now = 1_800_000_000L
    private fun days(n: Int): Long = now + n * 86_400L

    @Test
    fun stages() {
        assertEquals(ReplaceStage.NotYet, ReplaceStage.of(days(400), now))
        assertEquals(ReplaceStage.Within90Days, ReplaceStage.of(days(90), now))
        assertEquals(ReplaceStage.Within90Days, ReplaceStage.of(days(31), now))
        assertEquals(ReplaceStage.Within30Days, ReplaceStage.of(days(30), now))
        assertEquals(ReplaceStage.Within30Days, ReplaceStage.of(days(1), now))
        assertEquals(ReplaceStage.Due, ReplaceStage.of(days(0), now))
        assertEquals(ReplaceStage.Due, ReplaceStage.of(days(-10), now))
    }

    @Test
    fun eachStageIsToldOnce() {
        val date = days(60)
        val stage = ReplaceStage.of(date, now)
        assertEquals("Replace your Protect soon", stage.notice(ReplaceStage.NotYet, date)?.title)
        assertNull(stage.notice(ReplaceStage.Within90Days, date))
    }

    @Test
    fun laterStagesAreTold() {
        val date = days(-1)
        assertEquals("Your Protect is due for replacement", ReplaceStage.Due.notice(ReplaceStage.Within30Days, date)?.title)
        assertEquals("Replace your Protect this month", ReplaceStage.Within30Days.notice(ReplaceStage.NotYet, date)?.title)
    }

    @Test
    fun nothingFarAwayOrGoingBack() {
        assertNull(ReplaceStage.NotYet.notice(ReplaceStage.NotYet, days(400)))
        assertNull(ReplaceStage.NotYet.notice(ReplaceStage.Due, days(400)))
    }

    @Test
    fun theDateIsWrittenInEnglishWithoutADayPadding() {
        // 1 March 2030 is 1_898_553_600 seconds after 1970 (UTC midnight).
        val march = 1_898_553_600L
        assertEquals(
            "Its replace-by date is 1 March 2030, less than three months away.",
            ReplaceStage.Within90Days.notice(ReplaceStage.NotYet, march)?.body,
        )
        assertEquals(
            "Its replace-by date was 28 February 2030. Replace it with a new alarm.",
            ReplaceStage.Due.notice(ReplaceStage.NotYet, march - 1)?.body,
        )
        assertEquals(
            "Its replace-by date was 29 February 2028. Replace it with a new alarm.",
            ReplaceStage.Due.notice(ReplaceStage.NotYet, 1_835_395_200L + 43_200)?.body,
        )
        assertEquals(
            "Its replace-by date was 2 March 2030. Replace it with a new alarm.",
            ReplaceStage.Due.notice(ReplaceStage.NotYet, march, utcOffsetSeconds = 86_400 + 3600)?.body,
        )
    }
}
