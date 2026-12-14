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
