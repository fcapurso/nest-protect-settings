package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.Credential
import kotlinx.serialization.json.Json
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Where the lasting sign-in is kept between runs. */
interface CredentialStore {
    fun load(): Credential?
    fun save(credential: Credential)
    fun delete()
}

/** Keeps the credential in memory only. For tests, which must not touch a Keystore. */
class InMemoryCredentialStore(private var credential: Credential? = null) : CredentialStore {
    override fun load(): Credential? = credential
    override fun save(credential: Credential) {
        this.credential = credential
    }

    override fun delete() {
        credential = null
    }
}

/**
 * Keeps the credential as JSON, encrypted with AES-GCM, in [file]. The file holds the
 * 12 byte IV followed by the ciphertext. [key] says where the key comes from, so a JVM
 * test can pass a plain key and the app passes [keystoreKey].
 *
 * A file that cannot be read back, for example because the key was lost, is deleted and
 * reads as no credential, so the app asks for a sign-in instead of failing for good.
 */
class AesGcmCredentialStore(
    private val file: File,
    private val key: () -> SecretKey,
) : CredentialStore {

    override fun load(): Credential? {
        if (!file.isFile) return null
        return try {
            val data = file.readBytes()
            require(data.size > IV_BYTES) { "file too short" }
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, data, 0, IV_BYTES))
            val plain = cipher.doFinal(data, IV_BYTES, data.size - IV_BYTES)
            Json.decodeFromString(Credential.serializer(), plain.decodeToString())
        } catch (e: Exception) {
            file.delete()
            null
        }
    }

    override fun save(credential: Credential) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val plain = Json.encodeToString(Credential.serializer(), credential).encodeToByteArray()
        val data = cipher.iv + cipher.doFinal(plain)
        val temp = File(file.parentFile, file.name + ".tmp")
        temp.writeBytes(data)
        check(temp.renameTo(file)) { "could not replace the credential file" }
    }

    override fun delete() {
        file.delete()
    }

    private companion object {
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
        const val TAG_BITS = 128
    }
}

private const val KEY_ALIAS = "protect-credential"

/** The AES key kept in the Android Keystore, made on first use. It never leaves the Keystore. */
fun keystoreKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(android.security.keystore.KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
        android.security.keystore.KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build(),
    )
    return generator.generateKey()
}
