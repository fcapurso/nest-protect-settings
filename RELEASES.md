# Releases

What changed in each release, for the people who use the product, not for whoever
wrote it. `/release` drafts the next section; the release pipeline promotes it under a
version heading when it runs.

For the full development history, see the git log.

---

## [Unreleased]

_Nothing yet._

## [0.2.0] — 2026-12-13

Protect now signs in through Google's own page, watches your alarm from the menu bar and starts by itself when you log in. The app has a new name and a calmer look.

### Do this by hand

**1. Remove the old app.** The app is now called Protect, so the new one does not replace the old one. Quit Settings for Nest Protect, drag it from Applications to the Bin, then install Protect from the disk image.

### What you can now do

- **Sign in with Google inside the app.** Google's own page opens in a window. You sign in once and stay signed in. Pasting values from a browser still works as a fallback.
- **Watch the alarm from the menu bar.** An icon shows whether all is clear, turning amber or red when something needs you. Click it for the battery, the last read and Check now.
- **Get told when something is wrong.** Protect reads the alarm every 6 hours and sends one notification when it needs attention or cannot be read.
- **Start at login.** Protect starts in the background when you log in. Open at Login in the menu turns that off.
- **A calmer look.** A drawing of your alarm with its state, and an icon on each row.

### Smaller corrections

- Self tests no longer show heat and ultrasonic failures the Nest app never showed.

Checked on staging: no — this project does not deploy to staging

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
