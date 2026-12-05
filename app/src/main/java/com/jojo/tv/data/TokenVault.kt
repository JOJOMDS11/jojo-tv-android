package com.jojo.tv.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.IOException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Stores device identity and the recoverable Watch session encrypted by the Android Keystore. */
class TokenVault(context: Context) {
    private val prefs = context.getSharedPreferences("jojo_tv_secure", Context.MODE_PRIVATE)

    fun save(token: String) {
        require(token.matches(DEVICE_TOKEN_PATTERN)) { "Token de dispositivo inválido." }
        persist(TOKEN_KEY, encrypt(token))
    }

    fun read(): String? = runCatching {
        decrypt(prefs.getString(TOKEN_KEY, null))
            ?.takeIf { it.matches(DEVICE_TOKEN_PATTERN) }
    }.getOrNull()

    /** Stores the current event/session pair; the raw bearer is never written to preferences. */
    fun saveWatchSession(eventId: String, sessionToken: String) {
        require(eventId.isNotBlank() && eventId.length <= 220) { "Evento inválido para retomada." }
        require(sessionToken.matches(SESSION_TOKEN_PATTERN)) { "Sessão de reprodução inválida." }
        persist(WATCH_SESSION_KEY, encrypt("$eventId\n$sessionToken"))
    }

    /** Returns a resume token only for the same event. */
    fun readWatchSession(eventId: String): String? = runCatching {
        if (eventId.isBlank() || eventId.length > 220) return null
        val plain = decrypt(prefs.getString(WATCH_SESSION_KEY, null)) ?: return null
        val split = plain.indexOf('\n')
        if (split <= 0 || plain.substring(0, split) != eventId) return null
        plain.substring(split + 1).takeIf { it.matches(SESSION_TOKEN_PATTERN) }
    }.getOrNull()

    fun clearWatchSession(eventId: String? = null) {
        if (eventId.isNullOrBlank()) {
            persistRemove(WATCH_SESSION_KEY)
            return
        }
        val current = readWatchSession(eventId)
        if (current != null) persistRemove(WATCH_SESSION_KEY)
    }

    fun clear() {
        val ok = prefs.edit()
            .remove(TOKEN_KEY)
            .remove(WATCH_SESSION_KEY)
            .commit()
        if (!ok) throw IOException("Não foi possível limpar os dados seguros desta TV.")
    }

    private fun encrypt(value: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(cipher.iv + encrypted, Base64.NO_WRAP)
    }

    private fun decrypt(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val bytes = Base64.decode(raw, Base64.NO_WRAP)
        require(bytes.size > IV_SIZE)
        val iv = bytes.copyOfRange(0, IV_SIZE)
        val encrypted = bytes.copyOfRange(IV_SIZE, bytes.size)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        return cipher.doFinal(encrypted).toString(Charsets.UTF_8)
    }

    private fun persist(key: String, value: String) {
        if (!prefs.edit().putString(key, value).commit()) {
            throw IOException("Não foi possível salvar a identidade segura desta TV.")
        }
    }

    private fun persistRemove(key: String) {
        if (!prefs.edit().remove(key).commit()) {
            throw IOException("Não foi possível atualizar o estado seguro desta TV.")
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    companion object {
        // Do not change the existing alias: it must survive an in-place production APK update.
        private const val KEY_ALIAS = "jojo-tv-device-token-v1"
        private const val TOKEN_KEY = "device_token"
        private const val WATCH_SESSION_KEY = "watch_session"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_SIZE = 12
        private val DEVICE_TOKEN_PATTERN = Regex("^[A-Za-z0-9_-]{43}$")
        private val SESSION_TOKEN_PATTERN = Regex("^[A-Za-z0-9_-]{43}$")
    }
}
