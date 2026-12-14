package io.github.fcapurso.protect.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertNull

class JsonValueTest {
    @Test
    fun readsEveryKindOfValue() {
        val value = JsonValue.parse("""{"a":null,"b":true,"c":1.5,"d":"x","e":[1,2],"f":{"g":-12}}""")
        assertEquals(JsonValue.Null, value["a"])
        assertEquals(true, value["b"]?.boolValue)
        assertEquals(1.5, value["c"]?.doubleValue)
        assertEquals("x", value["d"]?.stringValue)
        assertEquals(listOf(JsonValue.Number(1.0), JsonValue.Number(2.0)), value["e"]?.arrayValue)
        assertEquals(-12, value["f"]?.get("g")?.intValue)
        assertEquals(-12L, value["f"]?.get("g")?.longValue)
        assertNull(value["missing"])
        assertNull(JsonValue.Str("x")["a"])
    }

    @Test
    fun aNumberThatLooksLikeAStringStaysAString() {
        assertEquals(JsonValue.Str("12"), JsonValue.parse("\"12\""))
        assertEquals(JsonValue.Str("true"), JsonValue.parse("\"true\""))
    }

    @Test
    fun wholeNumbersAreWrittenAsIntegers() {
        assertEquals("[-12,3,1.5,1700000000000]", JsonValue.Array(
            listOf(JsonValue.Number(-12.0), JsonValue.Number(3.0), JsonValue.Number(1.5), JsonValue.Number(1.7e12)),
        ).toJson())
    }

    @Test
    fun equalityDoesNotDependOnKeyOrder() {
        assertEquals(
            JsonValue.parse("""{"a":1,"b":[true,null]}"""),
            JsonValue.parse("""{"b":[true,null],"a":1}"""),
        )
    }

    @Test
    fun roundTripsThroughText() {
        val value = JsonValue.parse("""{"a":[1,{"b":"cé"}],"d":false}""")
        assertEquals(value, JsonValue.parse(value.toJson()))
    }

    @Test
    fun textThatIsNotJsonThrows() {
        assertFails { JsonValue.parse("<html>") }
    }
}
