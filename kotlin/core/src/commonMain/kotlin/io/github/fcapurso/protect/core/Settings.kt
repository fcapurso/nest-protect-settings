package io.github.fcapurso.protect.core

/**
 * Brightness of the Pathlight and the Nightly Promise light. The official app has one
 * control and always writes the same number to both fields.
 */
enum class Brightness(val rawValue: Int, val label: String) {
    Low(1, "Low"),
    Medium(2, "Medium"),
    High(3, "High");

    companion object {
        fun fromRaw(rawValue: Int): Brightness? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

/** The spoken languages the official app offered for this device. */
enum class SpokenLanguage(val rawValue: String, val label: String) {
    EnglishUK("en_GB", "English (UK)"),
    EnglishUS("en_US", "English (US)"),
    Italian("it_IT", "Italiano"),
    Dutch("nl_NL", "Nederlands");

    companion object {
        fun fromRaw(rawValue: String): SpokenLanguage? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

/**
 * One change, exactly as the official app sends it. This is the only way to build a
 * write, so the app cannot send any field the official app did not.
 */
sealed class SettingChange {
    data class Pathlight(val on: Boolean) : SettingChange()
    data class NightlyPromise(val on: Boolean) : SettingChange()
    data class SetBrightness(val level: Brightness) : SettingChange()
    data class SteamCheck(val on: Boolean) : SettingChange()
    data class HeadsUp(val on: Boolean) : SettingChange()
    data class SetLanguage(val language: SpokenLanguage) : SettingChange()
    data class Room(val whereId: String) : SettingChange()

    /** The fields that go into the MERGE value. */
    val fields: Map<String, JsonValue>
        get() = when (this) {
            is Pathlight -> mapOf(
                "night_light_enable" to JsonValue.Bool(on),
                "night_light_continuous" to JsonValue.Bool(false),
            )
            is NightlyPromise -> mapOf("ntp_green_led_enable" to JsonValue.Bool(on))
            is SetBrightness -> {
                val value = JsonValue.number(level.rawValue)
                mapOf("night_light_brightness" to value, "ntp_green_led_brightness" to value)
            }
            is SteamCheck -> mapOf("steam_detection_enable" to JsonValue.Bool(on))
            is HeadsUp -> mapOf("heads_up_enable" to JsonValue.Bool(on))
            is SetLanguage -> mapOf("device_locale" to JsonValue.Str(language.rawValue))
            is Room -> mapOf(
                "where_id" to JsonValue.Str(whereId),
                "spoken_where_id" to JsonValue.Str(whereId),
            )
        }

    val label: String
        get() = when (this) {
            is Pathlight -> "Pathlight ${onOff(on)}"
            is NightlyPromise -> "Nightly Promise ${onOff(on)}"
            is SetBrightness -> "Brightness ${level.label.lowercase()}"
            is SteamCheck -> "Steam Check ${onOff(on)}"
            is HeadsUp -> "Heads-Up ${onOff(on)}"
            is SetLanguage -> "Language ${language.label}"
            is Room -> "Room $whereId"
        }

    private fun onOff(on: Boolean) = if (on) "on" else "off"
}

/**
 * The only fields this app will ever write. Everything else, including anything to
 * do with firmware, alarms, hush or tests, is refused.
 */
val writableFields: Set<String> = setOf(
    "night_light_enable", "night_light_continuous",
    "ntp_green_led_enable",
    "night_light_brightness", "ntp_green_led_brightness",
    "steam_detection_enable",
    "heads_up_enable",
    "device_locale",
    "where_id", "spoken_where_id",
)

/** Throws [ProtectError.FieldNotAllowed] for the first field, in name order, that is not on the allow list. */
fun checkWritable(fields: Map<String, JsonValue>) {
    for (key in fields.keys.sorted()) {
        if (key !in writableFields) throw ProtectError.FieldNotAllowed(key)
    }
}
