package io.github.fcapurso.protect.core

import kotlin.math.abs
import kotlin.math.sign
import kotlin.math.truncate

/** Rounds half away from zero, as Swift's `rounded()` does. Kotlin's own `round` is half to even. */
internal fun roundHalfAway(x: Double): Double {
    val whole = truncate(x)
    return if (abs(x - whole) >= 0.5) whole + sign(x) else whole
}

/** One record ("bucket") as the service returns it. */
data class Bucket(
    val key: String,
    val revision: Long,
    /** Milliseconds since 1970, when the server last stored this record. */
    val timestamp: Long,
    val value: Map<String, JsonValue>,
) {
    val type: String get() = key.split(".").firstOrNull { it.isNotEmpty() } ?: ""
    val id: String get() = key.indexOf('.').let { if (it < 0) "" else key.substring(it + 1) }

    companion object {
        /** Reads one entry of `updated_buckets`, or null when it lacks a key or revision. */
        fun fromJson(json: JsonValue): Bucket? {
            val key = json["object_key"]?.stringValue ?: return null
            val revision = json["object_revision"]?.longValue ?: return null
            return Bucket(
                key = key,
                revision = revision,
                timestamp = json["object_timestamp"]?.longValue ?: 0,
                value = json["value"]?.objectValue ?: emptyMap(),
            )
        }
    }
}

/** A room the device can be placed in. */
data class Room(val id: String, val name: String)

/**
 * What the app shows for one smoke alarm, read from its topaz record.
 * Dates are epoch seconds, as the record holds them.
 */
data class SmokeAlarm(val record: Bucket) {
    val id: String get() = record.key

    private fun bool(key: String): Boolean? = record.value[key]?.boolValue
    private fun int(key: String): Int? = record.value[key]?.intValue
    private fun string(key: String): String? = record.value[key]?.stringValue
    private fun seconds(key: String): Long? = record.value[key]?.doubleValue?.takeIf { it > 0 }?.toLong()

    // Settings, as the server holds them now.
    val pathlight: Boolean? get() = bool("night_light_enable")
    val nightlyPromise: Boolean? get() = bool("ntp_green_led_enable")
    val brightness: Brightness? get() = int("night_light_brightness")?.let { Brightness.fromRaw(it) }
    val nightlyPromiseBrightness: Brightness? get() = int("ntp_green_led_brightness")?.let { Brightness.fromRaw(it) }
    val steamCheck: Boolean? get() = bool("steam_detection_enable")
    val headsUp: Boolean? get() = bool("heads_up_enable")
    val languageCode: String? get() = string("device_locale")
    val language: SpokenLanguage? get() = languageCode?.let { SpokenLanguage.fromRaw(it) }
    val roomId: String? get() = string("where_id")
    val spokenRoomId: String? get() = string("spoken_where_id")

    // Status, read only.
    val smokeStatus: Int? get() = int("smoke_status")
    val coStatus: Int? get() = int("co_status")
    val heatStatus: Int? get() = int("heat_status")
    val batteryHealthy: Boolean? get() = int("battery_health_state")?.let { it == 0 }

    /** Battery voltage in millivolts, as `battery_level` reports it. */
    val batteryLevel: Int? get() = int("battery_level")

    /**
     * A rough share of battery left, from 0 to 100, estimated from the voltage with a
     * curve fitted to the discharge of an L91 lithium AA cell, as ha-nest-protect does.
     * Null outside 3000 to 6000 mV, where the curve says nothing.
     */
    val batteryPercent: Int?
        get() {
            val mV = batteryLevel ?: return null
            if (mV <= 3000 || mV > 6000) return null
            val v = mV.toDouble()
            val (slope, intercept) = when {
                mV >= 4951 -> 0.001816609 to -8.548096886
                mV >= 4801 -> 0.000291667 to -0.991176471
                mV >= 4501 -> 0.001077342 to -4.730392157
                else -> 0.000434641 to -1.825490196
            }
            return roundHalfAway((slope * v + intercept) * 100).toInt().coerceIn(0, 100)
        }

    /**
     * The battery in words: the health the alarm reports, then the estimate rounded to
     * the nearest 10%, such as "Good, about 40% left" or "Replace soon, under 10% left".
     */
    val batterySummary: String
        get() {
            val health = batteryHealthy?.let { if (it) "Good" else "Replace soon" } ?: "Unknown"
            val percent = batteryPercent ?: return health
            if (percent < 10) return "$health, under 10% left"
            val rounded = roundHalfAway(percent / 10.0).toInt() * 10
            return "$health, about $rounded% left"
        }

    val linePower: Boolean? get() = bool("line_power_present")
    val removedFromBase: Boolean? get() = bool("removed_from_base")
    val model: String? get() = string("model")
    val softwareVersion: String? get() = string("software_version")
    val installedLanguage: String? get() = string("installed_locale")
    val replaceBySeconds: Long? get() = seconds("replace_by_date_utc_secs")
    val lastManualTestSeconds: Long? get() = seconds("latest_manual_test_end_utc_secs")
    val lastAudioTestSeconds: Long? get() = seconds("last_audio_self_test_end_utc_secs")
    val structureId: String? get() = string("structure_id")

    /** The result of one part's self test. */
    data class SelfTest(val part: String, val passed: Boolean)

    /** Self test results of the parts in [selfTestParts], sorted by part. */
    val selfTests: List<SelfTest>
        get() = record.value.mapNotNull { (key, value) ->
            if (!key.startsWith("component_") || !key.endsWith("_test_passed")) return@mapNotNull null
            val passed = value.boolValue ?: return@mapNotNull null
            if (key.length < "component_".length + "_test_passed".length) return@mapNotNull null
            val part = key.removePrefix("component_").removeSuffix("_test_passed")
            if (part !in selfTestParts) null else SelfTest(part, passed)
        }.sortedBy { it.part }

    /** The status fields that read as "all clear" when zero. */
    val allClear: Boolean get() = listOf(smokeStatus, coStatus, heatStatus).all { (it ?: 0) == 0 }

    companion object {
        /**
         * The parts whose `component_<part>_test_passed` field is a real self test result.
         * Others are left out: `heat` reads false on healthy alarms, and `us` is the
         * first-generation ultrasonic sensor, which the second generation does not have.
         */
        val selfTestParts: Set<String> = setOf("smoke", "co", "speaker", "buzzer", "led", "pir", "hum", "wifi")
    }
}

/** Everything read in one go. */
data class Snapshot(val buckets: List<Bucket>, val fetchedAtMillis: Long) {
    val alarms: List<SmokeAlarm>
        get() = buckets.filter { it.type == "topaz" }.map { SmokeAlarm(it) }.sortedBy { it.id }

    fun alarm(key: String): SmokeAlarm? = alarms.firstOrNull { it.id == key }

    /** Room names from the where.<structure> record, in name order without regard to case. */
    fun rooms(structureId: String?): List<Room> =
        buckets
            .filter { it.type == "where" && (structureId == null || it.id == structureId) }
            .flatMap { it.value["wheres"]?.arrayValue ?: emptyList() }
            .mapNotNull { entry ->
                val id = entry["where_id"]?.stringValue ?: return@mapNotNull null
                Room(id, entry["name"]?.stringValue ?: id)
            }
            .sortedWith { a, b -> String.CASE_INSENSITIVE_ORDER.compare(a.name, b.name) }
}

/** The server's answer to a write. */
data class WriteResult(val key: String, val revision: Long, val storedAtMillis: Long)
