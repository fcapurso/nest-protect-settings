# Settings for Nest Protect

> **Archived, December 2026.** This project is finished and no longer maintained. The Google Home app now shows every Nest Protect setting this app was built to change, spoken language included, so use the Google Home app instead. The code stays here for reference.

An unofficial macOS app to read and change the settings of a Nest Protect smoke and CO alarm after Google retires the Nest app on 25 January 2027. The Google Home app shows no settings for some Protects, so without the Nest app there is no way to change the spoken language, the Pathlight brightness or the other settings. Protect, this app, makes the same calls the Nest app made, from your Mac, and watches the alarm from the menu bar.

> **Unofficial, and at your own risk.** This project is not made, endorsed or supported by Google. It uses an undocumented API that Google can change or switch off at any time, and using it may break Google's terms of service. Nest and Nest Protect are trademarks of Google LLC, named here only to say which device the app works with. The alarm never depends on this app: whatever happens here, it keeps detecting smoke and CO.

## What it does for you

- **Settings you can no longer reach.** Change Pathlight, Nightly Promise, brightness, Steam Check, Heads-Up, spoken language and room, each with a confirmation before it is sent.
- **The server's truth.** Every setting shows the value the server holds and when that record was stored, read fresh before and after each change.
- **Status at a glance.** A picture of the alarm with its state, plus battery, self tests, firmware and replace-by date, in the window and from a menu bar icon that turns amber or red when something needs you.
- **A watch that runs by itself.** Protect starts at login, reads the alarm every 6 hours and sends one notification when it needs attention or cannot be read.
- **A quick check after the shutdown.** One button signs in and reads, step by step, and shows which step fails if the API stops answering.
- **Safe by design.** The app can only write the fields the Nest app wrote for these settings. Firmware, hush, tests and every other field are refused before anything is sent.
- **Sign in once.** Google's own sign-in page opens inside the app, and the sign-in stays in your Mac's Keychain.

## Who it is for

Owners of a Nest Protect whose Google Home app does not show its settings, who are fine allowing an app that Apple has not checked.

It is not for anyone who needs a supported product, Home Assistant, or control from a phone. For Home Assistant, see [ha-nest-protect](https://github.com/iMicknl/ha-nest-protect), which this app learned from.

## What it needs

- **Required:** a Mac with Apple silicon and macOS 14 or later.
- **Required:** a Nest Protect on a Google account (a migrated Nest account counts).
- **Optional:** Xcode or the Xcode Command Line Tools, only to build the app yourself instead of downloading it.
- **Optional:** Chrome or another browser with developer tools, only for the fallback sign-in if Google's page fails inside the app.

## Getting started

1. Download the `.dmg` from the [latest release](https://github.com/fcapurso/nest-protect-settings/releases/latest), open it and drag Protect to Applications.
2. Allow it once. The app is signed ad hoc and not notarised by Apple, because that needs a paid developer account, so macOS blocks the first launch:
   1. Open Protect from Applications. macOS says it cannot check it. Click Done.
   2. Open System Settings, then Privacy & Security. Scroll down to the message about Protect and click Open Anyway. Confirm with your password or Touch ID.
   3. Open Protect again and click Open Anyway.

   Each release also lists the disk image's SHA-256, to check the download with `shasum -a 256`.

3. Type the email address of the Google account your alarm is in and click Sign in with Google. Google's own page opens in a window. If it asks who will use this device, choose that you will, then agree. The window closes by itself and the app reads your alarm.
4. Allow notifications when macOS asks, so Protect can tell you when the alarm needs attention.

If Google's page fails, the sign-in screen takes two values pasted from a browser instead, found as [ha-nest-protect's guide](https://github.com/iMicknl/ha-nest-protect#manual-developer-tools) shows.

To build it yourself instead, clone the repository and run `scripts/build-app.sh`. The app lands in `build/`.

## How it works

The app has two parts. `ProtectCore` is plain Swift with no user interface: it signs in, reads the account's records and sends changes. It builds and tests on macOS and Linux. `ProtectSettings` is the SwiftUI app around it, with the Keychain storage and the menu bar icon. Releases are built on GitHub's macOS runners.

Signing in uses the page Android shows when a Google account is added. It leaves a one-time token, which the app swaps for a lasting token, as an Android phone does, and keeps in the Keychain. Each read turns that into a short-lived access token, then a Nest service token from Google's Nest auth proxy, which opens a session on home.nest.com.

Reading is one `app_launch` call, which returns the Protect's `topaz.<serial>` record. Each change is one `POST <transport>/v6/put` with a `MERGE` of only the changed fields on the `topaz` record, on top of the revision just read, exactly what the Nest app sent in a capture made on 12 December 2026. The alarm picks the change up when it next checks in, which can take up to 24 hours. The app shows what the server stored and when, and does not claim the alarm has applied it.

## Using it day to day

Protect runs in the menu bar from login. Click its icon for the state, the battery, when it last read the alarm, and Check now. A notification arrives only when something changes for the worse. Open at Login in the same menu turns starting at login off.

Open the window with Open Protect when you want to change a setting. Change it, confirm, and the app sends it and reads it back. Check the alarm within a day, for example with a Sound Check.

After 25 January 2027, click Check the API to see whether the service still answers. The check only reads. To remove your sign-in from the Mac, use Forget Google sign-in in the app menu.

## Where it stands

- **Working:** sign-in inside the app, reading settings and status, changing the seven settings, the menu bar watch with notifications, and the API check. Tested against recorded answers. First change on a real alarm is pending.
- **Not yet:** events and alarm history, a proof that a change reached the alarm, and an Android app, which is planned.
- **Unknown:** whether the API survives the Nest app shutdown on 25 January 2027.
- **Not notarised:** releases are signed ad hoc, so macOS asks you to allow the app once.
- **Not planned:** firmware, alarm tests, hush, and local or Bluetooth control.

## Where to go next

- [docs/project-brief.md](docs/project-brief.md): why this exists and what it deliberately leaves out.
- [RELEASES.md](RELEASES.md): what changed in each release.
- [NOTICE](NOTICE): credits and the ha-nest-protect licence.
- Contributions and forks are welcome. Never put serial numbers, tokens, cookies or traffic captures in an issue, a pull request or a commit.
- Licence: MIT, in [LICENSE](LICENSE).
