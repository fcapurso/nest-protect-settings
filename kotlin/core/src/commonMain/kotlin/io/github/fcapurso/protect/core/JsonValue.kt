package io.github.fcapurso.protect.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.abs

/**
 * A JSON value. The service's records are loosely typed, so the core keeps them as
 * JSON and reads the fields it knows about. Numbers are doubles, as in the Swift core.
 */
sealed class JsonValue {
    object Null : JsonValue() {
        override fun toString() = "null"
    }

    data class Bool(val value: Boolean) : JsonValue()
    data class Number(val value: Double) : JsonValue()
    data class Str(val value: String) : JsonValue()
    data class Array(val value: List<JsonValue>) : JsonValue()
    data class Object(val value: Map<String, JsonValue>) : JsonValue()

    /** The member of an object, or null when this is not an object or lacks the key. */
    operator fun get(key: String): JsonValue? = (this as? Object)?.value?.get(key)

    val boolValue: Boolean? get() = (this as? Bool)?.value
    val doubleValue: Double? get() = (this as? Number)?.value
    val intValue: Int? get() = doubleValue?.toInt()
    val longValue: Long? get() = doubleValue?.toLong()
    val stringValue: String? get() = (this as? Str)?.value
    val arrayValue: List<JsonValue>? get() = (this as? Array)?.value
    val objectValue: Map<String, JsonValue>? get() = (this as? Object)?.value

    fun toElement(): JsonElement = when (this) {
        Null -> JsonNull
        is Bool -> JsonPrimitive(value)
        // Whole numbers go out as integers, which is what the service sends.
        is Number ->
            if (value.isFinite() && value == kotlin.math.round(value) && abs(value) < 1e15) {
                JsonPrimitive(value.toLong())
            } else {
                JsonPrimitive(value)
            }
        is Str -> JsonPrimitive(value)
        is Array -> JsonArray(value.map { it.toElement() })
        is Object -> JsonObject(value.mapValues { it.value.toElement() })
    }

    /** The JSON text of this value. */
    fun toJson(): String = Json.encodeToString(JsonElement.serializer(), toElement())

    companion object {
        fun of(element: JsonElement): JsonValue = when (element) {
            is JsonNull -> Null
            is JsonPrimitive -> when {
                element.isString -> Str(element.content)
                element.content == "true" -> Bool(true)
                element.content == "false" -> Bool(false)
                else -> Number(element.content.toDouble())
            }
            is JsonArray -> Array(element.map { of(it) })
            is JsonObject -> Object(element.mapValues { of(it.value) })
        }

        /** Parses JSON text. Throws an exception when the text is not JSON. */
        fun parse(text: String): JsonValue = of(Json.parseToJsonElement(text))

        fun obj(vararg pairs: Pair<String, JsonValue>): Object = Object(linkedMapOf(*pairs))
        fun number(value: Int): Number = Number(value.toDouble())
        fun number(value: Long): Number = Number(value.toDouble())
    }
}
