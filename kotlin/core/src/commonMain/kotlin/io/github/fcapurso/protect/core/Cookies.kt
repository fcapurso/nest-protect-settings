package io.github.fcapurso.protect.core

// The cookie handling below follows the approach of ha-nest-protect
// (https://github.com/iMicknl/ha-nest-protect, MIT licence, see NOTICE).

/** One Set-Cookie header split into its name, value and whether it deletes the cookie. */
data class ParsedCookie(val name: String, val value: String, val deletes: Boolean)

/** What one response's Set-Cookie headers come to. */
data class CollectedCookies(val updated: Map<String, String>, val deleted: Set<String>)

/** Helpers for the Google cookie string the user pastes in. Times are epoch seconds. */
object Cookies {
    private fun String.trimBlank(): String = trim { it == ' ' || it == '\t' }

    fun parse(setCookie: String, nowSeconds: Long): ParsedCookie? {
        val parts = setCookie.split(";")
        val pair = parts.first()
        val eq = pair.indexOf('=')
        if (eq < 0) return null
        val name = pair.substring(0, eq).trimBlank()
        val value = pair.substring(eq + 1).trimBlank()
        if (name.isEmpty()) return null

        val attributes = HashMap<String, String>()
        for (raw in parts.drop(1)) {
            val piece = raw.split("=", limit = 2).filter { it.isNotEmpty() }
            val key = piece.firstOrNull()?.trimBlank()?.lowercase() ?: continue
            attributes[key] = if (piece.size > 1) piece[1].trimBlank() else ""
        }

        var deletes = false
        val maxAge = attributes["max-age"]
        val seconds = maxAge?.toIntOrNull()
        if (seconds != null) {
            deletes = seconds <= 0
        } else {
            val date = attributes["expires"]?.let { httpDate(it) }
            if (date != null) deletes = date <= nowSeconds
        }
        return ParsedCookie(name, value, deletes)
    }

    /**
     * Splits a response's Set-Cookie headers into new values and deleted names.
     * A name only counts as deleted when no header in the same response sets it,
     * because Google often sends a fresh value and a deletion side by side.
     */
    fun collect(headers: List<String>, nowSeconds: Long): CollectedCookies {
        val updated = LinkedHashMap<String, String>()
        val deleted = LinkedHashSet<String>()
        for (header in headers) {
            val cookie = parse(header, nowSeconds) ?: continue
            if (cookie.deletes) deleted.add(cookie.name) else updated[cookie.name] = cookie.value
        }
        return CollectedCookies(updated, deleted - updated.keys)
    }

    /**
     * Merges new values into a cookie header string, keeping the order of the
     * original and dropping the names in [deleted].
     */
    fun merge(original: String, updated: Map<String, String>, deleted: Set<String> = emptySet()): String {
        if (updated.isEmpty() && deleted.isEmpty()) return original
        val order = ArrayList<String>()
        val values = HashMap<String, String>()
        for (raw in original.split(";").filter { it.isNotEmpty() }) {
            val part = raw.trimBlank()
            val eq = part.indexOf('=')
            if (eq < 0) continue
            val name = part.substring(0, eq).trimBlank()
            if (name !in values) order.add(name)
            values[name] = part.substring(eq + 1).trimBlank()
        }
        for ((name, value) in updated.entries.sortedBy { it.key }) {
            if (name !in values) order.add(name)
            values[name] = value
        }
        return order.filter { it !in deleted }.joinToString("; ") { "$it=${values[it] ?: ""}" }
    }

    private val months = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")

    /**
     * An HTTP date in the three forms Google uses, such as `Thu, 01 Jan 1970 00:00:00 GMT`,
     * `Thu, 01-Jan-1970 00:00:00 GMT` and `Thursday, 01-Jan-70 00:00:00 GMT`, as epoch
     * seconds. Null when it is none of them. The zone is read as GMT.
     */
    internal fun httpDate(text: String): Long? {
        val afterDay = text.substringAfter(',', text).trim()
        val tokens = afterDay.split(' ', '-').filter { it.isNotEmpty() }
        if (tokens.size < 4) return null
        val day = tokens[0].toIntOrNull() ?: return null
        val month = months.indexOf(tokens[1].lowercase().take(3)) + 1
        if (month == 0) return null
        var year = tokens[2].toIntOrNull() ?: return null
        if (tokens[2].length <= 2) year += if (year < 70) 2000 else 1900
        val clock = tokens[3].split(':')
        if (clock.size != 3) return null
        val hour = clock[0].toIntOrNull() ?: return null
        val minute = clock[1].toIntOrNull() ?: return null
        val second = clock[2].toIntOrNull() ?: return null
        if (day !in 1..31 || hour !in 0..23 || minute !in 0..59 || second !in 0..60) return null
        return daysFromCivil(year, month, day) * 86_400L + hour * 3600L + minute * 60L + second
    }

    /** Days since 1970-01-01 of a calendar date (Howard Hinnant's civil algorithm). */
    internal fun daysFromCivil(year: Int, month: Int, day: Int): Long {
        val y = (if (month <= 2) year - 1 else year).toLong()
        val era = (if (y >= 0) y else y - 399) / 400
        val yoe = y - era * 400
        val doy = (153 * (month + (if (month > 2) -3 else 9)) + 2) / 5 + day - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }
}
