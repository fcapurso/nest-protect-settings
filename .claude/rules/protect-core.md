---
paths: ["Sources/ProtectCore/**", "Sources/ProtectSettings/**", "kotlin/**", "fixtures/**"]
---
# The core and the app: what may be written to the alarm
<!-- layer: project -->

- **Writes go through `SettingChange` and `writableFields` only.** The device is a smoke and CO alarm. A write to a field the official app never wrote could change how it alarms or updates, and nobody could undo it from here. So never add a raw write path, and add a field to `writableFields` only when a capture of the official app shows that exact field being written for that setting.
- **Send the same fields together that the official app sends together.** Brightness writes both `night_light_brightness` and `ntp_green_led_brightness`, Pathlight writes `night_light_continuous: false` with `night_light_enable`, room writes `where_id` and `spoken_where_id`. The server accepts half of a pair, and the alarm then behaves in ways nobody tested.
- **Read right before a write.** The write carries `base_object_revision`, the revision last read. A stale one may be refused or may overwrite a newer change.
- **No Google identifiers in the code, with one agreed exception.** No client ids or secrets. The only ones allowed are the two public Android signature hashes and the package name in `GoogleAccount.swift`, which the in-app sign-in needs and Filippo accepted on 12 December 2026. Add no others without asking him. Credentials live only in the Keychain, and the sign-in web view keeps no data.
- **Google's Android sign-in endpoint goes through `PlainTLSTransport` only.** It refuses TLS that offers ALPN, which URLSession always does, so a request sent through URLSession fails with BadAuthentication.
- **`ProtectCore` imports Foundation only.** The unit stage builds it on Linux. SwiftUI, AppKit and Security belong in `ProtectSettings`.
- **Two cores, one behaviour.** The Kotlin core under kotlin/ is a port of ProtectCore. A change to what either core sends or reads goes to both, with the shared test files in fixtures/core changed first.
