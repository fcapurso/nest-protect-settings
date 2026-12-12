# Project brief: Settings for Nest Protect

## Problem

Filippo owns a Nest Protect (2nd gen, battery). Google retires the Nest app on 25 January 2027. The Google Home app shows no settings for this Protect on his account, only the Safety Checkup. After that date he has no way to change the spoken language, the Pathlight and Nightly Promise brightness, or the other settings the Nest app offers. The research report of 12 December 2026 found that every one of those settings is a single call to the same unofficial API, and that a small tool can make that call.

## Appetite

Small, about 15 hours over two or three steps. The tool must work before 25 January 2027 so it can be tested while the Nest app still works as a reference.

## Solution sketch

- A native macOS app for Apple silicon, started only when needed, published as a disk image on each GitHub release. No server, nothing running in the background.
- Sign-in reuses the method of ha-nest-protect: the user pastes a Google issue_token URL and cookies once. They go in the macOS Keychain.
- The app shows the server's value of each of the seven settings the Nest app changes, and when the server stored it.
- Each change is sent the way the Nest app sends it: one MERGE of only the changed fields on the topaz record, after a confirmation.
- A read-only status section: alarms, battery, self tests, firmware, replace-by date.
- A check button that signs in and reads, step by step, to see quickly whether the API still answers after the shutdown.

## Rabbit holes

- Signing in without pasting cookies. Google blocks sign-in in embedded web views, and the master token route needs Google app signatures in the code. Paste once, keep the rotated cookies.
- Proving that a change reached the device. The server only says what it stored. The device picks it up when it checks in, up to 24 hours later. The app says so and does not guess.
- Events and history. They live in other records and other services. Status fields only for now.

## Out of scope

- Firmware, alarm tests, hush, or anything else that could stop the alarm from working. The core refuses to write any field outside an allow list.
- Local or Bluetooth control. The research found no usable path.
- Other platforms, a server, Home Assistant, Homey or Google Home integration.
- Notarised releases. They need a paid Apple developer account. Releases are ad hoc signed disk images built in CI, and the README says how to allow the app once.
