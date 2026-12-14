---
paths: ["android/**"]
---
# The Android app
<!-- layer: project -->

- **The Android build runs only on GitHub Actions.** The container cannot reach dl.google.com, where the Android Gradle plugin and AndroidX live. `kotlin/gradlew -p android` with Temurin 17 is the command, and `.github/workflows/android-app.yml` is where it runs.
- **Writes go through the Kotlin core only.** The app sends a `SettingChange` with `ProtectClient.apply` on an alarm read just before, and never builds a MERGE body or names a field.
- **The token swap never offers ALPN.** Google's Android sign-in endpoint goes through `AuthTransport`, which is `UrlConnectionTransport` with `PlainTlsTransport` as the fallback. Never OkHttp, Ktor or Cronet for it.
- **The credential lives only under the Android Keystore**, in an AES-GCM encrypted file of the app's private storage, and backup is off. The sign-in WebView keeps nothing: it clears cookies and storage before and after.
