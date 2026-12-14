package io.github.fcapurso.protect.core

/**
 * How the alarm is, as three levels. `Alarm` when smoke, CO or heat is reported,
 * `Warning` when the battery is not healthy or a self test failed, `Ok` otherwise.
 */
enum class AlarmHealth {
    Ok, Warning, Alarm;

    companion object {
        fun of(alarm: SmokeAlarm): AlarmHealth = when {
            !alarm.allClear -> Alarm
            alarm.batteryHealthy == false || alarm.selfTests.any { !it.passed } -> Warning
            else -> Ok
        }

        /** Why the alarm is not all clear, in plain words and a fixed order. */
        fun reasons(alarm: SmokeAlarm): List<String> {
            val reasons = ArrayList<String>()
            if ((alarm.smokeStatus ?: 0) > 0) reasons.add("Smoke reported")
            if ((alarm.coStatus ?: 0) > 0) reasons.add("Carbon monoxide reported")
            if ((alarm.heatStatus ?: 0) > 0) reasons.add("Heat reported")
            if (alarm.batteryHealthy == false) reasons.add("The battery needs replacing")
            for (test in alarm.selfTests) {
                if (!test.passed) reasons.add("Self test failed: ${test.part}")
            }
            return reasons
        }
    }
}

/** What one scheduled or manual read came to. */
sealed class ReadOutcome {
    data class Read(val health: AlarmHealth, val reasons: List<String>) : ReadOutcome()
    data class Failed(val reason: String) : ReadOutcome()
}

data class Notice(val title: String, val body: String)

/**
 * Decides which reads deserve a notification. It keeps two streaks apart: a health
 * streak, ended only by an all clear read, and a failure streak, ended by any read.
 * A failed read does not end the health streak, so a failure between two warnings
 * does not repeat the warning.
 */
class NoticeTracker {
    private var notifiedHealth = AlarmHealth.Ok
    private var failures = 0

    fun record(outcome: ReadOutcome): Notice? {
        when (outcome) {
            is ReadOutcome.Read -> {
                failures = 0
                when (outcome.health) {
                    AlarmHealth.Ok -> {
                        notifiedHealth = AlarmHealth.Ok
                        return null
                    }
                    AlarmHealth.Warning -> {
                        if (notifiedHealth != AlarmHealth.Ok) return null
                        notifiedHealth = AlarmHealth.Warning
                        return Notice("Protect needs attention", outcome.reasons.joinToString(". "))
                    }
                    AlarmHealth.Alarm -> {
                        if (notifiedHealth == AlarmHealth.Alarm) return null
                        notifiedHealth = AlarmHealth.Alarm
                        return Notice("Protect reported an alarm", outcome.reasons.joinToString(". "))
                    }
                }
            }
            is ReadOutcome.Failed -> {
                failures += 1
                if (failures != 2) return null
                return Notice("Protect could not read the alarm", outcome.reason)
            }
        }
    }
}

/** How close the alarm is to its replace-by date. The ordinals are stored, so they never change. */
enum class ReplaceStage(val rawValue: Int) {
    NotYet(0), Within90Days(1), Within30Days(2), Due(3);

    /**
     * The notice for reaching this stage after [last], or null when there is nothing
     * new to say. A stage is told once: going back, for a new alarm with a later date,
     * says nothing. The date in the text is the day in the zone [utcOffsetSeconds]
     * east of UTC, written in English as `1 March 2030`.
     */
    fun notice(after: ReplaceStage, replaceBySeconds: Long, utcOffsetSeconds: Int = 0): Notice? {
        if (this <= after) return null
        val day = longDate(replaceBySeconds + utcOffsetSeconds)
        return when (this) {
            NotYet -> null
            Within90Days -> Notice("Replace your Protect soon", "Its replace-by date is $day, less than three months away.")
            Within30Days -> Notice("Replace your Protect this month", "Its replace-by date is $day, less than 30 days away.")
            Due -> Notice("Your Protect is due for replacement", "Its replace-by date was $day. Replace it with a new alarm.")
        }
    }

    companion object {
        fun of(replaceBySeconds: Long, nowSeconds: Long): ReplaceStage {
            val days = (replaceBySeconds - nowSeconds).toDouble() / 86_400
            return when {
                days <= 0 -> Due
                days <= 30 -> Within30Days
                days <= 90 -> Within90Days
                else -> NotYet
            }
        }

        private val monthNames = listOf(
            "January", "February", "March", "April", "May", "June",
            "July", "August", "September", "October", "November", "December",
        )

        /** `d MMMM yyyy` in English, from epoch seconds, by hand so no platform formatter is needed. */
        internal fun longDate(epochSeconds: Long): String {
            val z = epochSeconds.floorDiv(86_400L) + 719_468
            val era = z.floorDiv(146_097L)
            val doe = z - era * 146_097
            val yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
            val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
            val mp = (5 * doy + 2) / 153
            val day = doy - (153 * mp + 2) / 5 + 1
            val month = if (mp < 10) mp + 3 else mp - 9
            val year = yoe + era * 400 + (if (month <= 2) 1 else 0)
            return "$day ${monthNames[(month - 1).toInt()]} $year"
        }
    }
}
