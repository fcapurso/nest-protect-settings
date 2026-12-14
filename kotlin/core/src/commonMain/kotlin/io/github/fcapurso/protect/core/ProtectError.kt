package io.github.fcapurso.protect.core

/** Everything the core throws. The messages are the ones the Swift core shows. */
sealed class ProtectError(override val message: String) : Exception(message) {
    /** Google refused the sign-in. The user must sign in again. */
    data class SignInExpired(val detail: String) :
        ProtectError("Google no longer accepts the saved sign-in ($detail). Paste a new one.")

    /** Google or the service asks to slow down. */
    data object Throttled : ProtectError("Google asks to slow down. Try again in a few minutes.")

    /** The service answered with an error status. */
    data class Service(val status: Int, val step: String) :
        ProtectError("The service answered $status while $step.")

    /** The network call itself failed. */
    data class Network(val detail: String) : ProtectError("Network error: $detail")

    /** The answer did not have the expected shape. The API may have changed. */
    data class Unexpected(val detail: String) :
        ProtectError("Unexpected answer: $detail. The API may have changed.")

    /** A write was refused before sending because it names a field this app may not change. */
    data class FieldNotAllowed(val field: String) :
        ProtectError("Refused to write $field. Only the listed settings may be changed.")

    /** The device is not in the account. */
    data object DeviceNotFound : ProtectError("The smoke alarm was not found in this account.")
}
