# Releases

What changed in each release, for the people who use the product, not for whoever
wrote it. `/release` drafts the next section; the release pipeline promotes it under a
version heading when it runs.

For the full development history, see the git log.

---

## [Unreleased]

_Nothing yet._

## [0.1.0] — 2026-12-12

First release. Settings for Nest Protect lets you read and change your smoke alarm's settings from a Mac, after Google retires the Nest app on 25 January 2027. It is unofficial and uses an undocumented API that Google may switch off.

### What you can now do

- Change Pathlight, Nightly Promise, brightness, Steam Check, Heads-Up, spoken language and room, each after a confirmation.
- See the value the server holds for each setting, and when it was stored.
- See alarms, battery, self tests, firmware and the replace-by date.
- Check in one click whether the API still answers.
- Sign in once by pasting two values from your browser. They stay in your Mac's Keychain.

### Install

Open the .dmg and drag the app to Applications. The app is not notarised, so allow it once under System Settings, Privacy & Security, Open Anyway. The [README](https://github.com/fcapurso/nest-protect-settings#getting-started) has the steps.

Checked on staging: no — this project does not deploy to staging

---
