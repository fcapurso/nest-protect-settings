# Project brief: Protect, settings for Nest Protect

## Problem

Filippo owns a Nest Protect (2nd gen, battery). Google retires the Nest app on 25 January 2027. The Google Home app shows no settings for this Protect on his account, only the Safety Checkup. After that date he has no way to change the spoken language, the Pathlight and Nightly Promise brightness, or the other settings the Nest app offers. The research report of 12 December 2026 found that every one of those settings is a single call to the same unofficial API, and that a small tool can make that call.

## Appetite

Small, about 15 hours over two or three steps. The tool must work before 25 January 2027 so it can be tested while the Nest app still works as a reference.

## Solution sketch

- A native macOS app for Apple silicon, published as a disk image on each GitHub release. No server. It may stay in the menu bar to show status and warn about problems, reading only now and then.
- Called Protect, with the line Settings for Nest Protect, not affiliated with Google, wherever the app introduces itself.
- Sign-in happens inside the app on Google's own page, once. The lasting token goes in the macOS Keychain. Pasting browser values stays as a fallback.
- A simple, good-looking window with little text, a calm palette like the Nest app's, icons for each setting and an original drawing of the alarm.
- The app shows the server's value of each of the seven settings the Nest app changes, and when the server stored it.
- Each change is sent the way the Nest app sends it: one MERGE of only the changed fields on the topaz record, after a confirmation.
- A read-only status section: alarms, battery, self tests, firmware, replace-by date.
- A check button that signs in and reads, step by step, to see quickly whether the API still answers after the shutdown.

## Rabbit holes

- Signing in. Google can refuse sign-in from an app, and the lasting token route needs two public Google app signatures in the code, which Filippo accepted on 12 December 2026. If Google refuses it, fall back to pasting browser values rather than chasing workarounds.
- Proving that a change reached the device. The server only says what it stored. The device picks it up when it checks in, up to 24 hours later. The app says so and does not guess.
- Events and history. They live in other records and other services. Status fields only for now.

## Out of scope

- Firmware, alarm tests, hush, or anything else that could stop the alarm from working. The core refuses to write any field outside an allow list.
- Local or Bluetooth control. The research found no usable path.
- iOS, Windows, a server, Home Assistant, Homey or Google Home integration. Android is in scope since 13 December 2026, as an APK built with Kotlin Multiplatform, each platform with its own native look (docs/superpowers/specs/2026-12-13-more-platforms.md).
- Google's logos, photos or the bare product name as the app's name. They would make the app look official.
- Notarised releases. They need a paid Apple developer account. Releases are ad hoc signed disk images built in CI, and the README says how to allow the app once.
