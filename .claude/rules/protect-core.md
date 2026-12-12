---
paths: ["Sources/ProtectCore/**", "Sources/ProtectSettings/**"]
---
# The core and the app: what may be written to the alarm
<!-- layer: project -->

- **Writes go through `SettingChange` and `writableFields` only.** The device is a smoke and CO alarm. A write to a field the official app never wrote could change how it alarms or updates, and nobody could undo it from here. So never add a raw write path, and add a field to `writableFields` only when a capture of the official app shows that exact field being written for that setting.
- **Send the same fields together that the official app sends together.** Brightness writes both `night_light_brightness` and `ntp_green_led_brightness`, Pathlight writes `night_light_continuous: false` with `night_light_enable`, room writes `where_id` and `spoken_where_id`. The server accepts half of a pair, and the alarm then behaves in ways nobody tested.
- **Read right before a write.** The write carries `base_object_revision`, the revision last read. A stale one may be refused or may overwrite a newer change.
- **No Google identifiers in the code.** No client ids, secrets or app signatures. The pasted issue_token URL carries what Google needs. Credentials live only in the Keychain.
- **`ProtectCore` imports Foundation only.** The unit stage builds it on Linux. SwiftUI, AppKit and Security belong in `ProtectSettings`.
