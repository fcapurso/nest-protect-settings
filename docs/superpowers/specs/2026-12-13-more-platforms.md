# Protect on Android, and later iOS and Windows: scoping

Written 13 December 2026, after Filippo asked for an Android app delivered as an APK, built
so it can later run on iOS and Windows too. The Mac app stays. This is scoping only.

## What has to be the same on every platform

- **The same writes.** The allow list of fields, the pairs sent together and the read
  right before a write are what keep the alarm safe. A second copy of the core must
  produce byte for byte the same MERGE bodies as `ProtectCore`.
- **The same sign-in limits.** Google's page runs inside the app, then the one-time token
  is swapped for the lasting token. Only the two public Android signature hashes and the
  package name already agreed are allowed. No client ids.
- **Google's Android sign-in endpoint needs TLS without ALPN.** On macOS this is
  `PlainTLSTransport`. Every other platform needs its own way to open such a connection,
  and this is the riskiest part of any port.
- **Credentials only in the platform's secure store**: Android Keystore, iOS Keychain,
  Windows Credential Manager.

## Sign-in on Android

It is the same flow as on the Mac, inside a WebView. Passkeys for google.com do not work
there either: Android lets a WebView use passkeys only for a website the app owns, proven
with Digital Asset Links (developer.android.com/identity/sign-in/credential-manager-webview).
Password managers such as LastPass can fill the password through Android's autofill, and
Google's "Tap Yes on your phone" prompt works as on any Google page. So sign-in on the
phone is likely a little easier than on the Mac, but not passkey easy.

## Options

| Option | Android | iOS later | Windows later | Mac app | Fit with `ProtectCore` |
|---|---|---|---|---|---|
| Kotlin Multiplatform with Compose Multiplatform | native, first class | Compose for iOS stable since May 2025 | Compose desktop on the JVM | stays SwiftUI, could use the shared core later | port the core to Kotlin, keep the Swift one in step through shared test files |
| Flutter | good | good | good | could replace the Swift app one day | port the core to Dart, same test files |
| Swift on Android (Skip, or the Swift SDK for Android) | works, young | the Swift app already fits | no practical UI | stays | reuse `ProtectCore` as is |
| A separate native Android app in Kotlin | native | none | none | stays | port the core once, no sharing |

## Recommendation

Kotlin Multiplatform with Compose Multiplatform. Android is the next platform and is
Kotlin's home ground, with the Keystore, background work and notifications all native.
The same code reaches iOS and Windows when wanted. Kotlin reads much like Swift, so the
core ports almost line by line, and the Mac app keeps working untouched.

Two cores carry a risk of drifting apart. Shared test files keep them in step: one folder
of made-up records and the exact MERGE bodies each change must produce, read by both the
Swift tests and the Kotlin tests. A change to one core then fails the other's tests until
both agree.

Flutter is the close second. It would be the better pick if one shared look on every
platform, the Mac included, mattered more than a native Android app.

## Decision

On 13 December 2026 Filippo chose Kotlin Multiplatform, with one rule: each platform looks
like its own platform, not one shared look everywhere. So only the core is shared. Each
app draws its own screens with the platform's own toolkit:

- Android: Jetpack Compose with Material 3, the standard Android look.
- macOS: the existing SwiftUI app, unchanged.
- iOS, if wanted: SwiftUI, which can reuse the Swift `ProtectCore` directly.
- Windows, if wanted: a native Windows toolkit, chosen when that platform is asked for.

Compose Multiplatform's shared screens are not used.

## Estimate

About 11 effort points in this project's scale, a sprint about the size of Sprint 1:

1. Spike: sign-in and the token swap working on an Android phone, TLS without ALPN
   included. 2 points. Go or no-go for the rest.
2. Shared Kotlin core with the shared test files, also read by the Swift tests. 4 points.
3. Android app: sign-in, status, the seven settings with confirmations, Keystore. 3 points.
4. CI builds a signed APK and attaches it to each GitHub release. 2 points. The signing
   key lives in a GitHub secret, never in the repository.

Background checks and notifications on Android come after, as their own item.

## Brief changes this needs

"Other platforms" leaves the brief's out of scope list: Android is in, iOS and Windows
stay out until asked for. The appetite grows past the first 15 hours.
