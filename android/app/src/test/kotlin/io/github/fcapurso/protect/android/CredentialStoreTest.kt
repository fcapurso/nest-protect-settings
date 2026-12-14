package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.Credential
import io.github.fcapurso.protect.core.MasterToken
import io.github.fcapurso.protect.core.SignIn
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CredentialStoreTest {
    @get:Rule val folder = TemporaryFolder()

    private fun newKey(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    private fun file() = File(folder.root, "credential.bin")

    private val master = Credential.Master(MasterToken("someone@example.test", "made-up-master-token", "0123456789abcdef"))
    private val cookies = Credential.Cookies(
        SignIn.of("https://accounts.google.com/o/oauth2/iframerpc?action=issueToken", "SID=a; HSID=b"),
    )

    @Test fun masterTokenRoundTrips() {
        val key = newKey()
        AesGcmCredentialStore(file()) { key }.save(master)
        assertEquals(master, AesGcmCredentialStore(file()) { key }.load())
    }

    @Test fun cookieCredentialRoundTripsAndSaveReplaces() {
        val key = newKey()
        val store = AesGcmCredentialStore(file()) { key }
        store.save(master)
        store.save(cookies)
        assertEquals(cookies, store.load())
    }

    @Test fun theFileHoldsNoReadableToken() {
        val key = newKey()
        AesGcmCredentialStore(file()) { key }.save(master)
        assertFalse(file().readText(Charsets.ISO_8859_1).contains("made-up-master-token"))
    }

    @Test fun noFileReadsAsNoCredential() {
        assertNull(AesGcmCredentialStore(file()) { newKey() }.load())
    }

    @Test fun aCorruptFileReadsAsNoCredentialAndIsDeleted() {
        val key = newKey()
        val store = AesGcmCredentialStore(file()) { key }
        store.save(master)
        val bytes = file().readBytes()
        bytes[bytes.size - 1] = (bytes[bytes.size - 1].toInt() xor 1).toByte()
        file().writeBytes(bytes)
        assertNull(store.load())
        assertFalse(file().exists())
    }

    @Test fun aLostKeyReadsAsNoCredentialAndIsDeleted() {
        AesGcmCredentialStore(file()) { newKey() }.save(master)
        assertNull(AesGcmCredentialStore(file()) { newKey() }.load())
        assertFalse(file().exists())
    }

    @Test fun aTooShortFileIsDeleted() {
        file().writeBytes(byteArrayOf(1, 2, 3))
        assertNull(AesGcmCredentialStore(file()) { newKey() }.load())
        assertFalse(file().exists())
    }

    @Test fun deleteRemovesTheFile() {
        val store = AesGcmCredentialStore(file()) { newKey() }
        store.save(master)
        assertTrue(file().exists())
        store.delete()
        assertFalse(file().exists())
    }
}
