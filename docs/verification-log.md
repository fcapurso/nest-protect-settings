# Manual verification log

Outcomes of checks only a person can perform. Every entry names its kind; the kinds this
project uses are listed in `.claude/commands/manual-check.md`.

A check that is not recorded did not happen — including the ones that passed and the ones
that were skipped. Each entry is written **before** anyone runs it, with the result
`pending`, so a check nobody came back to is visible rather than forgotten. Drafted and
recorded through `/manual-check`. Newest first.

## Entry template

```markdown
### YYYY-MM-DD — <what was checked> (<kind> | <kind> + <kind>)

- **Change:** `plan/<branch>` at `<short sha>`, <where it runs>
- **Pre-conditions:** <what must exist before step 1>

| # | Step | Expected |
|---|---|---|
| 1 | <action> | <what the person should see> |

- **Result:** pending · pass · fail — step N: <what was seen instead> · skipped — <why>
- **Notes:** observed by <who>; anything unexpected
- **Closes:** `<catalog id>` — "<criterion text>" · or none

#### Round 2 — YYYY-MM-DD — <what changed since round 1>

<same fields; earlier rounds are never edited>
```

## Entries

### 2026-12-14 — Sprint 2 combined check, Mac and Android (interactive)

- **Change:** `check/sprint-2` at `08a1151`, which merges `plan/title-bar-line`, `plan/clear-battery-level`, `plan/replace-by-reminder` and `plan/android-app` (on `plan/shared-kotlin-core`). The disk image of its `macOS app` run on Filippo's M1 Mac, the APK of its `Android app` run on his Nothing Phone 2
- **Pre-conditions:** Filippo at home with the alarm on its base. Protect 0.2.0 quit on the Mac. On the phone, installing apps from the browser or Files allowed once

| # | Step | Expected |
|---|---|---|
| 1 | Copy the check build of Protect over the one in Applications and open it. Screenshot while it reads, and again once the alarm shows | No line across the title bar in either screenshot, and the refresh button in the same place |
| 2 | Click refresh and screenshot while it spins. Close the window, open it from the menu bar, screenshot | No line, refresh in the same place |
| 3 | Choose Forget Google sign-in, screenshot the sign-in screen, then sign in again | No line, refresh greyed out in the same place, then the alarm shows |
| 4 | Read the Battery row in the window and in the menu bar | Good or Replace soon, then an estimate such as "about 40% left", and no raw number |
| 5 | On the phone, install the APK and open Protect. Type the Google email, tap Sign in with Google and sign in on Google's page | The page closes by itself and the alarm shows, in Android's own look |
| 6 | Read the status card and the settings on the phone | The same values as the Mac window shows, battery worded as on the Mac |
| 7 | On the phone, change Brightness one step and tap Send in the dialog | A dialog asks first. After Send it says it was saved and shows the new value |
| 8 | On the Mac, click refresh | Brightness shows the value set on the phone |
| 9 | Set Brightness back from either app, then press the alarm's button for a Sound Check | The check passes |
| 10 | Close Protect on the phone and open it again | The alarm loads without signing in |

- **Result:** pass
- **Notes:** observed by Filippo on 2026-12-14, who reported "The rest is all pass" in the project thread. One check for the whole of Sprint 2, as he asked on 13 December 2026. The replace-by reminder has no step: its date is years away, and its rules are unit tests. Beside the steps he reported five things to improve, each filed as its own backlog item: sign-in shows as a new Android device in his Google security settings, no Forget Google sign-in found on the Mac, no alarm drawing on the phone, no mark for a change the alarm has not picked up yet, and no way to start the alarm's tests
- **Closes:** `title-bar-line` — both criteria (steps 1 to 3) · `clear-battery-level` — all three criteria (steps 4, 6) · `android-app` — "Filippo signs in on his phone with Google's own page, and the lasting token is kept only under the Android Keystore." (steps 5, 10) · `android-app` — "The app shows the alarm's status as the Mac app does, in Android's own look." (step 6) · `android-app` — "Each of the seven settings is sent only after a confirmation, through the Kotlin core, with the same MERGE body as the Mac app." (steps 7, 8, with the emulator test for the other six)

### 2026-12-13 — No line across the title bar, in every state (visual)

- **Change:** `plan/title-bar-line`, the disk image the `macOS app` workflow builds for it, on Filippo's Mac
- **Pre-conditions:** Protect quit, this build copied to Applications over the old one

| # | Step | Expected |
|---|---|---|
| 1 | Open Protect from Applications and take a screenshot of the title bar while it reads the alarm, then again once the alarm shows | No line across the title bar in either, the refresh button in the same place |
| 2 | Click the refresh button and take a screenshot while it spins | No line, the spinner where the button was |
| 3 | Close the window, choose Open Protect in the menu bar, and take a screenshot | No line |
| 4 | Choose Forget Google sign-in in the app menu, take a screenshot of the sign-in screen, then sign in again | No line, the refresh button greyed out on the sign-in screen |

- **Result:** skipped — folded into the Sprint 2 combined check of 2026-12-14, steps 1 to 3, which Filippo passed
- **Notes:** Filippo asked on 13 December 2026 for one check for the whole sprint instead of one per change

### 2026-12-13 — Protect starts by itself at login (interactive)

- **Change:** `plan/open-at-login`, the disk image the `macOS app` workflow builds for it, on Filippo's Mac
- **Pre-conditions:** Protect quit, this build copied to Applications over the old one, then opened once from Applications

| # | Step | Expected |
|---|---|---|
| 1 | Click the Protect icon in the menu bar and take a screenshot | The menu has Open at Login with a tick |
| 2 | Log out and log back in, then take a screenshot of the desktop | The Protect icon is in the menu bar and no Protect window opened |
| 3 | Choose Open at Login in the menu, so the tick goes, then log out and back in | Protect is not running after the login: no icon in the menu bar |
| 4 | Open Protect from Applications, click the menu bar icon and take a screenshot | The window opens and Open at Login has no tick, so the off stayed off |

- **Result:** pass. Filippo found all four steps as expected (2026-12-13)

### 2026-12-12 — Protect in the menu bar, with notifications (interactive)

- **Change:** `plan/background-app`, the disk image the `macOS app` workflow builds for it, on Filippo's Mac
- **Pre-conditions:** that build installed and signed in

| # | Step | Expected |
|---|---|---|
| 1 | Open Protect and look at the menu bar, then take a screenshot | A Protect icon in the menu bar, plain while the alarm is all clear |
| 2 | Click the icon and take a screenshot | The state, the battery line, Last read with a time, then Check now, Open Protect and Quit Protect |
| 3 | Close the window, then choose Open Protect in the menu | The app keeps running with the window closed, and the window comes back |
| 4 | Turn Wi-Fi off, choose Check now twice, then turn Wi-Fi on | macOS asks whether Protect may show notifications, and after allowing, one notification says Protect could not read the alarm |
| 5 | Choose Check now once more | The menu shows a new Last read time and no further notification appears |

- **Result:** fail at step 1. Filippo found steps 1 to 5 as expected, but a thin horizontal line ran across the window's title bar, through the title and the refresh button (2026-12-13)
- **Notes:** the amber and red states and the 6-hour schedule are covered by unit tests, not by making the alarm fail or waiting 6 hours
- **Closes:** `menu-bar-status` — criteria 1 and 2 for all clear, criterion 3 for the launch read · `problem-notifications` — criterion 1, criterion 3

#### Round 2 — 2026-12-13 — the toolbar holds one item that swaps the refresh button for a spinner

| # | Step | Expected |
|---|---|---|
| 1 | Open Protect and look at the window's title bar, then take a screenshot | No line across the title bar, the title and the refresh button clear |

- **Result:** pass. Filippo found the title bar clean (2026-12-13)

### 2026-12-12 — The app is called Protect (visual)

- **Change:** `plan/short-app-name`, the disk image the `macOS app` workflow builds for it, on Filippo's Mac
- **Pre-conditions:** the old app removed from Applications, this build installed from its disk image

| # | Step | Expected |
|---|---|---|
| 1 | Open the disk image | The volume and the app are both named Protect |
| 2 | Open the app and look at the Dock and the menu bar | Both say Protect |
| 3 | Choose About Protect in the app menu | The About box says Protect, with the line Settings for Nest Protect, not affiliated with Google |
| 4 | Choose Forget Google sign-in, then look at the sign-in screen | Under Sign in it says Settings for Nest Protect, not affiliated with Google |

- **Result:** pass. Filippo checked the build on his Mac, sent a screenshot of the window titled Protect, and said "name is OK" (2026-12-13)
- **Notes:** step 4 signs you out, so sign in again afterwards
- **Closes:** `short-app-name` — criteria 1 and 2

### 2026-12-12 — A calm window with a drawing of the alarm (visual)

- **Change:** `plan/app-looks`, the disk image the `macOS app` workflow builds for it, on Filippo's Mac
- **Pre-conditions:** that build installed and signed in, the alarm read once

| # | Step | Expected |
|---|---|---|
| 1 | Open the app in light mode and take a screenshot | A drawing of the alarm at the top with a green ring and "All clear", a soft background and a teal-green accent |
| 2 | Look at the status and settings rows | Each row has an icon beside its name, and every text is easy to read |
| 3 | Switch macOS to dark mode and take a screenshot | The same layout, calm and readable in dark |
| 4 | Look for any Google logo, wordmark or four-colour G | None |

- **Result:** pass. Filippo checked the build on his Mac and said "looks good!" (2026-12-12)
- **Notes:** the amber and red rings are checked in code review and the previews, not by making the alarm fail
- **Closes:** `nest-like-colours` — all three criteria · `alarm-picture-and-icons` — criteria 2 and 3, and criterion 1 for green

### 2026-12-12 — Sign in with Google inside the app (interactive)

- **Change:** `in-app-google-sign-in`, the app built by the `macOS app` workflow on Filippo's Mac
- **Pre-conditions:** the build of this branch installed, no sign-in saved (Forget Google sign-in in the app menu)

| # | Step | Expected |
|---|---|---|
| 1 | Open the app | The sign-in screen asks only for the email address, with the paste method folded away below |
| 2 | Type the Google email and click Sign in with Google | Google's own sign-in page opens in a window |
| 3 | Sign in, choose that you will use this device, agree | The window closes by itself and the app shows the alarm |
| 4 | Quit the app and open it again | The alarm loads without signing in |

- **Result:** pass
- **Notes:** observed by Filippo on 2026-12-12. A passkey kept in LastPass failed in the window, so he signed in with his password. Google asked "who will be using this device (you or your child)", which is Google's Android account page and not an app error. After quitting and reopening, the alarm loaded with no sign-in. The sign-in works, but the experience is rough, so tips on the sign-in screen are a new backlog item.
- **Closes:** `easy-google-sign-in` — all five criteria

### 2026-12-12 — First read and write on the real alarm (interactive)

- **Change:** `main` at `4b21dcb`, release 0.1.0 on Filippo's Mac
- **Pre-conditions:** 0.1.0 installed, Filippo at home, the alarm on its base

| # | Step | Expected |
|---|---|---|
| 1 | Sign in and wait for the alarm to load | The seven settings show values, each with when the server stored it |
| 2 | Read the status section | Alarms, battery, self tests, firmware and replace-by date are filled in |
| 3 | Change the spoken language to English (US) and confirm | The app says it was saved, reads again and shows en_US, and says it can take up to 24 hours |
| 4 | Within a day, press the alarm's button for a Sound Check | The alarm speaks English and the check passes |

- **Result:** pending
- **Notes:** waiting on the easier sign-in (`easy-google-sign-in`), because Filippo found the paste method too contorted to finish
- **Closes:** `read-protect-settings` — "After signing in once, starting the app shows the seven settings with their current server values." · `read-protect-settings` — "Each value shows when the server stored it." · `read-protect-settings` — "The status section shows alarms, battery, self tests, firmware and replace-by date." · `change-protect-settings` — "After a change the app reads again and shows the new server value."

### 2026-12-12 — Install 0.1.0 from the release (interactive)

- **Change:** `main` at `4b21dcb`, the v0.1.0 GitHub release on Filippo's M1 Mac
- **Pre-conditions:** the v0.1.0 release published by the promote pipeline

| # | Step | Expected |
|---|---|---|
| 1 | Download the disk image from the release and open it | A window with the app and a link to Applications |
| 2 | Drag the app to Applications and open it, then Open Anyway in Privacy & Security | The app opens on its sign-in screen |

- **Result:** pass
- **Notes:** observed by Filippo, who reported in the project thread that the app opens
- **Closes:** `install-from-release` — "A person can open the disk image, drag the app to Applications, allow it once and see it open."

