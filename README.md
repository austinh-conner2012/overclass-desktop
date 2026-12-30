# Crown of Seams desktop

The desktop app for [Crown of Seams](https://overclasshq.com/crown-of-seams): the same game as the website (your
kingdom, your account, the Multiverse) in its own window, always up to date.

The app was called Overclass until 2.0. Its package name (`overclass`), its id (`com.xgameshq.overclass`) and the
folder it keeps things in (`Overclass`) are still that on purpose: an installed copy updates in place and nothing
saved is lost.

## Download

Get the latest version from [Releases](../../releases/latest), or from https://overclasshq.com/download:

| | File |
|---|---|
| Windows | `Crown-of-Seams-Setup.exe` |
| Mac (Apple Silicon and Intel) | `Crown-of-Seams-mac.dmg` |
| Chromebook / Linux | `Crown-of-Seams-linux-amd64.deb` (ARM Chromebooks: `Crown-of-Seams-linux-arm64.deb`) |

- **Windows:** run the installer. If Windows says it "protected your PC", click **More info → Run anyway** (the app isn't signed with a paid certificate).
- **Mac:** open the .dmg and drag Crown of Seams into Applications. The first time, right-click it and choose **Open** (or System Settings → Privacy & Security → **Open Anyway**).
- **Chromebook:** the simplest way is **Install** at overclasshq.com/download. For the file: turn on Linux (Settings → Advanced → Developers), then open the .deb from the Files app.

F11 toggles full screen.

## Building

```
npm install
npm start          # run it
npm run dist       # build for this computer into dist/
```

Pushing a tag like `v2.0.1` builds Windows, Mac and Linux on GitHub and publishes a release. Each release also
carries `Overclass-mac.zip`: the same Mac app in a folder with its old name, which is what a 1.x app's own updater
looks for.

The icon is the game's own (`games/crown-of-seams/src/favicon.svg` in the site's repository), drawn at 1024 px:
`build/icon.png` to the edges (Windows, Linux), `build/icon-mac.png` inset on the Mac's grid, `icon.png` the window's.

## Installed Story and the Steam edition

Run `npm ci` here. In xgames, run `npm run build:games`. Set `CROWN_GAME` to the absolute path to `public/crown-of-seams` if the repositories are not siblings. The packager checks the production script hash and rejects development output. Use a clean output directory for each platform.

* `npm test` checks slot revisions, cloud failure, auth ticket lifetime and the installed resource boundary with local doubles.
* `npm run preview` builds a standalone offline Story preview for the current platform. Add `-- --win` or `-- --linux` for x64 directory builds. Launch `Crown of Seams.exe` on Windows or `crown-of-seams` on Linux with the resources folder beside it. The preview uses a separate profile and has no Steam connection.
* With the game's assigned `STEAM_APP_ID` in the build environment, `npm run steam` builds the Steam directory under `dist/steam`. Serve that directory as the depot. Don't include a developer app ID file, a Web API key or account credentials. No command here uploads a depot.
* `npm run dist` continues to build the existing website client. Neither the preview nor the Steam edition runs the standalone GitHub updater.

### Integration checklist

1. Configure the same App ID in Steamworks and the site's steam-auth service. Keep the Web API key in the server's secret store. The existing site bridge uses a Web API ticket with identity `overclass`. Story works without an XGames login. The Multiverse needs the online site and an XGames account.
2. Configure Steam Cloud for Remote Storage API writes. Allow at least three files and room for three 6 MiB payloads plus metadata. `story-1.json` through `story-3.json` hold revisioned compressed saves. Don't add Auto-Cloud rules over the browser profile. Test a clean machine, offline progress, disabled sync, two diverging devices, recovery and switching Steam users.
3. Publish the achievement definitions below in the partner test environment. Test each against a clean profile, restart and verify the overlay. The game also checks existing milestones on the next successful Story save.

| API name | Player milestone |
| --- | --- |
| BREAK_THE_BARS | Escape the cell |
| WIN_THE_CROWN | Finish the opening |
| SEAL_THE_NEST | Seal the nest |
| FIRST_CHOICE | Choose the fate of the lost |
| HIGH_KEEP | Reach Keep level three |
| AT_THE_LOOM | Complete a campaign ending |

Install from a private branch before release. Test an update over a populated profile and a rollback, recheck saves while offline, and test sign-in, controller, overlay, cloud conflict and quit on every supported platform. A preview or a mocked test cannot certify Steam.

### Social in the installed Steam game

**Social → Steam achievements** opens Steam’s achievements panel even when signed out of the game site. After a successful Story checkpoint, the game keeps unsent award IDs locally per Steam user. Other characters, site credentials and cloud files are excluded from the queue. It retries at launch, on reconnect and about once a minute when pending. **Retry** requests an immediate attempt. The client checks cached activation and asks Steam to store the stats. Acceptance by the local SDK does not certify synchronization with the partner service.

**Social → Party → Invite via Steam** opens the Steam friend picker while online in a public numbered planet or one of the six campaign frontiers. Enable invitations and activity sharing, with availability set to Online. No private world codes, home addresses, character identifiers, tokens or player names go into the lobby metadata. The invitation carries only a known destination and an expiry. Repeated clicks reuse the same private lobby for up to ten minutes. Leaving the world, losing the connection, going private and quitting all close the picker’s lobby.

**Social → Requests → Review** checks an accepted Steam invitation, whether the game was already running or Steam launched it using `+connect_lobby`. It briefly joins the Steam lobby to read the destination, then leaves. Review the open PvP warning. Choose **Enter** or **Switch world** to travel, or cancel. The realm still checks access, capacity and character progress. A Steam invitation does not add a friend, form a party, grant building rights or reserve a place.

Before shipping the Steam depot, check with two licensed test users. Try an invitation while the second player is in-game and again from a closed game. Test overlay disabled, changing worlds, privacy changes, travel locks, expiry, loss of connection, switching Steam users, and a pending unlock before and after restarting. Do not include any test credentials, account data or App ID file in the package. The [Steam lobby guide](https://partner.steamgames.com/doc/features/multiplayer/matchmaking) and [achievement API](https://partner.steamgames.com/doc/api/ISteamUserStats) describe the platform side.
