# Settings for Nest Protect

An unofficial macOS app to read and change the settings of a Nest Protect smoke and CO alarm after Google retires the Nest app on 25 January 2027. The Google Home app shows no settings for some Protects, so without the Nest app there is no way to change the spoken language, the Pathlight brightness or the other settings. This app makes the same calls the Nest app made, from your Mac, when you need it.

> **Unofficial, and at your own risk.** This project is not made, endorsed or supported by Google. It uses an undocumented API that Google can change or switch off at any time, and using it may break Google's terms of service. Nest and Nest Protect are trademarks of Google LLC, named here only to say which device the app works with. The alarm never depends on this app: whatever happens here, it keeps detecting smoke and CO.

## What it does for you

- **Settings you can no longer reach.** Change Pathlight, Nightly Promise, brightness, Steam Check, Heads-Up, spoken language and room, each with a confirmation before it is sent.
- **The server's truth.** Every setting shows the value the server holds and when that record was stored, read fresh before and after each change.
- **Status at a glance.** Alarms, battery, self tests, firmware, model and replace-by date, read only.
- **A quick check after the shutdown.** One button signs in and reads, step by step, and shows which step fails if the API stops answering.
- **Safe by design.** The app can only write the fields the Nest app wrote for these settings. Any other field, such as firmware, hush or tests, is refused before anything is sent.
- **Your sign-in stays on your Mac.** It lives in the macOS Keychain and is sent only to Google to sign in.

## Who it is for

Owners of a Nest Protect whose Google Home app does not show its settings, who are comfortable copying two values out of a browser's developer tools and allowing an app that Apple has not checked.

It is not for anyone who needs a supported product, an always-on bridge, Home Assistant, or control from a phone. For Home Assistant, see [ha-nest-protect](https://github.com/iMicknl/ha-nest-protect), which this app learned from.

## What it needs

- **Required:** a Mac with Apple silicon and macOS 14 or later.
- **Optional:** Xcode or the Xcode Command Line Tools, only to build the app yourself instead of downloading it.
- **Required:** a Nest Protect on a Google account (a migrated Nest account counts), and Chrome or another browser with developer tools, for the one-time sign-in.

## Getting started

1. Download the `.dmg` from the [latest release](https://github.com/fcapurso/nest-protect-settings/releases/latest), open it and drag the app to Applications.
2. Allow it once. The app is signed ad hoc and not notarised by Apple, because that needs a paid developer account, so macOS blocks the first launch:
   1. Open the app from Applications. macOS says it cannot check it. Click Done.
   2. Open System Settings, then Privacy & Security. Scroll down to the message about Settings for Nest Protect and click Open Anyway. Confirm with your password or Touch ID.
   3. Open the app again and click Open Anyway. From then on it opens normally.

   Each release also lists the disk image's SHA-256, to check the download with `shasum -a 256`.

3. Get your sign-in values. These steps follow [ha-nest-protect's guide](https://github.com/iMicknl/ha-nest-protect#manual-developer-tools):
   1. In Chrome, open a normal window (not private) and open the developer tools with Option-Command-I. Go to the Network tab.
   2. Type `issueToken` in the filter box. Go to home.nest.com and click Sign in with Google.
   3. Click the call that starts with `iframerpc`. Copy the whole Request URL. That is the issue_token URL.
   4. Type `oauth2/iframe` in the filter box. Click the last `iframe` call. Under Request Headers, copy the whole `cookie` value, without the word cookie.
   5. Close the tab. Do not sign out of home.nest.com, because that ends the sign-in.
4. Paste both values into the app and click Sign in. The app reads your alarm and shows its settings.

If the sign-in stops working later, the app says so. Repeat step 3 and paste the new values.

To build it yourself instead, clone the repository and run `scripts/build-app.sh`. The app lands in `build/`.

## How it works

The app has two parts. `ProtectCore` is plain Swift with no user interface: it signs in, reads the account's records and sends changes. It builds and tests on macOS and Linux. `ProtectSettings` is the SwiftUI app around it, with the Keychain storage. Each release is built on GitHub's macOS runners by the promote pipeline, which tags the release and publishes the app as a disk image.

Sign-in has three steps. The pasted issue_token URL and cookies get a Google access token. That token gets a service token from Google's Nest auth proxy, and the service token opens a session on home.nest.com. Google rotates some cookies on each sign-in, so the app saves the new ones back to the Keychain.

Reading is one `app_launch` call. The Protect's settings and status are in its `topaz.<serial>` record, and room names in `where.<structure>`.

Each change is one `POST <transport>/v6/put` with a `MERGE` of only the changed fields on the `topaz` record, on top of the revision just read. That is exactly what the Nest app sends, as seen in a capture of the Nest app made on 12 December 2026. The alarm picks the change up when it next checks in, which can take up to 24 hours. The server only says what it stored, so the app shows that and when, and does not claim the alarm has applied it.

## Using it day to day

Open the app when you want to change something. It signs in and reads the alarm each time. Change a setting, confirm, and the app sends it and reads again to show the new server value. Check the alarm within a day, for example by pressing its button for a Sound Check and listening to the language it speaks.

After 25 January 2027, click Check the API to see whether the service still answers. The check only reads.

To remove your sign-in from the Mac, use Forget Google sign-in in the app menu.

## Where it stands

- **Working:** sign-in, reading settings and status, changing the seven settings, and the API check. Tested against recorded answers. First test on a real alarm is pending.
- **Not yet:** events and alarm history, and a proof that a change reached the alarm.
- **Unknown:** whether the API survives the Nest app shutdown on 25 January 2027.
- **Not notarised:** releases are signed ad hoc, so macOS asks you to allow the app once.
- **Not planned:** firmware, alarm tests, hush, and local or Bluetooth control.

## Where to go next

- [docs/project-brief.md](docs/project-brief.md): why this exists and what it deliberately leaves out.
- [RELEASES.md](RELEASES.md): what changed in each release.
- [NOTICE](NOTICE): credits and the ha-nest-protect licence.
- Contributions and forks are welcome. Never put serial numbers, MAC addresses, tokens, cookies or traffic captures in an issue, a pull request or a commit.
- Licence: MIT, in [LICENSE](LICENSE).
