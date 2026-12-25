// Crown of Seams for Windows, Mac and Linux (Chromebook): the game from overclasshq.com in its own window.
// It's the same game as the website (your kingdom, your account, the Multiverse) and always the latest
// version. F11 toggles full screen.
// (The app was called Overclass until 2.0. Its package name, its id and the folder it keeps things in
// are still that, so an installed copy updates in place and nothing saved is lost.)
const { app, BrowserWindow, Menu, ipcMain, shell, screen, session } = require('electron');
const fs = require('fs');
const path = require('path');
const platform = require('./steam');
const editionFile = path.join(process.resourcesPath, 'edition.json');
const edition = app.isPackaged && fs.existsSync(editionFile) ? JSON.parse(fs.readFileSync(editionFile)) : null;
const { startUpdates, checkNow } = require('./updater');
const { copyStorage } = require('./migrate');

// The game (and every update to it) comes from overclasshq.com. xgameshq.com is the same site under
// its old name: links to it still open in the app, and what you'd saved there moves across once (migrate.js).
const SITE = 'https://overclasshq.com';
const OLD_SITE = 'https://xgameshq.com';
const GAME = SITE + '/crown-of-seams';                                 // (straight to the game: no redirect on the way)

// Everything kept on this computer (the saved kingdom, the sign-in, what the game keeps to open quickly)
// stays in the folder it has always been in. Under the app's new name it would start empty.
app.setPath('userData', path.join(app.getPath('appData'), edition ? (edition.preview ? 'Crown Preview' : 'Crown Steam') : 'Overclass'));

// Settings the game can change (Graphics → VSync); they need a restart, so they're read up front.
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch (e) { return {}; } }
const settings = readSettings();
// Record a cause and date for an optional bug report. Never send a dump,
// URL, account identity or generated report to a remote service.
const crashFile = path.join(app.getPath('userData'), 'last-crash.json');
ipcMain.on('crown:crash', e => {
  let crash = null;
  if (platform.allowed(e)) {
    try {
      const { at, reason } = JSON.parse(fs.readFileSync(crashFile, 'utf8'));
      crash = platform.crashSummary(reason, at);
    } catch { /* no local crash */ }
  }
  e.returnValue = crash;
});

// Graphics: always the fast GPU on laptops that have two, and WebGL even on graphics chips Chromium
// is wary of (instead of slow software drawing). Windows: the fast Direct3D 11 path, and nothing
// forced on top of it — forced rasterization / zero-copy trip some Windows drivers, and when the GPU
// process falls over Chromium quietly draws everything in software. The Mac keeps those (fine there).
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('use-angle', 'd3d11');
} else if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
}
// Never slow the game down for being in the background or partly covered (timers, frames, online play).
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// VSync off: no frame-rate limit (the game's FPS cap keeps it steady).
if (settings.vsync === false) {
  app.commandLine.appendSwitch('disable-gpu-vsync');
  app.commandLine.appendSwitch('disable-frame-rate-limit');
}

let steam = null;
if (edition?.appId) {
  const sdk = require(path.join(process.resourcesPath, 'steamworks.js'));
  if (sdk.restartAppIfNecessary(edition.appId)) app.exit(0);
  else {
    try {
      sdk.electronEnableSteamOverlay();
      steam = sdk.init(edition.appId);
      platform.connect(steam, ipcMain, app);
    } catch {
      require('electron').dialog.showErrorBox('Crown of Seams', 'Open Steam and launch from your Library.');
      app.exit(1);
    }
  }
}
ipcMain.on('crown:edition', e => { e.returnValue = platform.allowed(e) && edition ? (steam ? 'steam' : 'preview') : ''; });
ipcMain.handle('crown:quit', e => { if (platform.allowed(e)) app.quit(); });
ipcMain.handle('overclass:get-vsync', () => settings.vsync !== false);
ipcMain.handle('overclass:version', () => app.getVersion());
ipcMain.handle('overclass:check-updates', () => edition ? false : checkNow());   // the game's Settings → Check for updates
// Settings → Graphics → Window size: the usual sizes that fit this screen, the current one, and fullscreen.
const WINDOW_SIZES = [[1280, 720], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
ipcMain.handle('overclass:window-sizes', e => {
  const win = BrowserWindow.fromWebContents(e.sender); if (!win) return null;
  const area = screen.getDisplayMatching(win.getBounds()).workAreaSize;
  const [w, h] = win.getContentSize();
  return { sizes: WINDOW_SIZES.filter(([sw, sh]) => sw <= area.width && sh <= area.height), current: w + 'x' + h, full: win.isFullScreen() };
});
ipcMain.handle('overclass:set-window-size', (e, size) => {
  const win = BrowserWindow.fromWebContents(e.sender); if (!win) return false;
  if (size === 'full') { win.setFullScreen(true); return true; }
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(size); if (!m) return false;
  if (win.isFullScreen()) win.setFullScreen(false);
  if (win.isMaximized()) win.unmaximize();
  setTimeout(() => { win.setContentSize(+m[1], +m[2]); win.center(); }, win.isFullScreen() ? 700 : 0);   // (leaving fullscreen takes a moment)
  return true;
});
ipcMain.handle('overclass:set-vsync', (e, on) => {
  settings.vsync = !!on;
  try { fs.writeFileSync(settingsFile, JSON.stringify(settings)); } catch (err) { return false; }
  app.relaunch();
  app.exit(0);
  return true;
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    title: 'Crown of Seams',
    backgroundColor: '#0b0907',                                      // the game page's own dark, so nothing flashes as it arrives
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,                                   // keep full speed (and online play) when the window isn't focused
      v8CacheOptions: 'bypassHeatCheck',                             // keep the game's compiled script from the first run on (it is 2 MB: compiling it again each start is slow)
    },
  });
  win.webContents.on('will-prevent-unload', event => {
    const result = require('electron').dialog.showMessageBoxSync(win, {
      type:'warning', buttons:['Keep playing','Leave without saving'], cancelId:0, defaultId:0,
      message:'Your latest checkpoint could not be saved.'
    });
    if (result === 1) event.preventDefault();
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    if (win.isDestroyed() || details.reason === 'clean-exit') return;
    try {
      const crash = platform.crashSummary(details.reason, new Date().toISOString());
      fs.writeFileSync(crashFile, JSON.stringify(crash), { mode:0o600 });
    } catch { /* reopening takes priority if storage is full */ }
    const result = require('electron').dialog.showMessageBoxSync(win, {
      type:'warning', buttons:['Reopen','Quit'], message:'Game interrupted', detail:'Reopen your last checkpoint from Continue.'
    });
    if (!result) win.loadURL(GAME); else win.close();
  });
  win.loadURL(GAME);

  // overclasshq.com pages (the game, signing in) stay in the app, and so do xgameshq.com ones (the old
  // address of the same site); any other link opens in your browser.
  const onSite = url => [SITE, OLD_SITE].some(s => url === s || url.startsWith(s + '/')) || url.startsWith('file:');
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (onSite(url)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!onSite(url)) { e.preventDefault(); shell.openExternal(url); }
  });

  // Can't reach the game (and it isn't saved for offline yet): a page with a Try again button.
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'));   // -3: a load we cancelled ourselves
  });

  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  return win;
}

// No menu bar on Windows / Linux (Alt is the game's aim key, and would pop it up); the Mac keeps its
// standard menu for Cmd+Q, full screen and so on.
if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

app.whenReady().then(async () => {
  if (edition) platform.installBundle(session.defaultSession, require('electron').net,
    path.join(process.resourcesPath, 'game'), edition.preview);
  else session.defaultSession.preconnect({ url: SITE, numSockets: 2 });   // reach for the site while the window is still being made
  // First start on the new address: bring your saved game across from the old one (once). Only if there
  // is anything saved at all: a new install opens the game at once.
  if (!edition && !settings.movedToOverclassHq) {
    const saved = fs.existsSync(path.join(app.getPath('userData'), 'Local Storage'));
    const r = saved ? await copyStorage(OLD_SITE, SITE) : { copied: 0, kept: 0 };
    if (r) { settings.movedToOverclassHq = true; try { fs.writeFileSync(settingsFile, JSON.stringify(settings)); } catch (e) {} }
  }
  const win = createWindow();
  if (!edition) setTimeout(() => { if (!win.isDestroyed()) startUpdates(win); }, 6000);   // keeps this app itself up to date (after the game is up: it never competes with the game for the network)
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
