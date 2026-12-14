package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.SmokeAlarm
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** One line of the status card. */
data class StatusRow(val title: String, val value: String)

/** Dates in the phone's own language and zone. [locale] and [zone] are for tests. */
class DateTexts(locale: Locale = Locale.getDefault(), zone: ZoneId = ZoneId.systemDefault()) {
    private val dateOnly = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).withZone(zone)
    private val dateShortTime = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale).withZone(zone)
    private val timeOnly = DateTimeFormatter.ofLocalizedTime(FormatStyle.MEDIUM).withLocale(locale).withZone(zone)
    private val dateTime = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.MEDIUM).withLocale(locale).withZone(zone)

    fun date(epochSeconds: Long): String = dateOnly.format(Instant.ofEpochSecond(epochSeconds))
    fun dateAndShortTime(epochSeconds: Long): String = dateShortTime.format(Instant.ofEpochSecond(epochSeconds))
    fun time(epochMillis: Long): String = timeOnly.format(Instant.ofEpochMilli(epochMillis))
    fun dateAndTime(epochMillis: Long): String = dateTime.format(Instant.ofEpochMilli(epochMillis))
}

/** The rows of the status card, the same as on the Mac. Rows with no value in the record are left out as there. */
fun statusRows(alarm: SmokeAlarm, roomName: String?, dates: DateTexts): List<StatusRow> = buildList {
    add(StatusRow("Alarms", if (alarm.allClear) "All clear" else "Smoke, CO or heat reported"))
    add(StatusRow("Room", roomName ?: "Unknown"))
    add(StatusRow("Battery", alarm.batterySummary))
    alarm.replaceBySeconds?.let { add(StatusRow("Replace by", dates.date(it))) }
    alarm.lastManualTestSeconds?.let { add(StatusRow("Last manual test", dates.dateAndShortTime(it))) }
    add(StatusRow("Model", alarm.model ?: "Unknown"))
    add(StatusRow("Firmware", alarm.softwareVersion ?: "Unknown"))
    val tests = alarm.selfTests
    val failed = tests.filter { !it.passed }.map { it.part }
    add(
        StatusRow(
            "Self tests",
            when {
                tests.isEmpty() -> "Unknown"
                failed.isEmpty() -> "All ${tests.size} passed"
                else -> "Failed: ${failed.joinToString(", ")}"
            },
        ),
    )
    add(StatusRow("Server record saved", dates.dateAndTime(alarm.record.timestamp)))
}
