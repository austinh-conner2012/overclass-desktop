// Overclass Arena is a separate app. Crown still owns the old Overclass profile and updater.
const { app, BrowserWindow, Menu, ipcMain, shell, screen, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { SITE, GAME, destination } = require('./navigation');
app.setPath('userData', path.join(app.getPath('appData'), 'Overclass Arena'));
if (process.platform === 'win32') app.setAppUserModelId('com.overclasshq.arena');

// Settings the game can change (Graphics → VSync); they need a restart, so they're read up front.
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch (e) { return {}; } }
const settings = readSettings();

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

ipcMain.handle('overclass:get-vsync', () => settings.vsync !== false);
ipcMain.handle('overclass:version', () => app.getVersion());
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
    title: 'Overclass',
    backgroundColor: '#090b10',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,                                   // keep full speed (and online play) when the window isn't focused
    },
  });
  const openOutside = url => {
    if (destination(url) === 'browser') shell.openExternal(url).catch(() => {});
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (destination(url) === 'game') win.loadURL(url);
    else openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (destination(url) !== 'game') {
      e.preventDefault();
      openOutside(url);
    }
  });
  const offline = () => win.loadFile(path.join(__dirname, 'offline.html'));
  // A deployment delay or stale site redirect must never boot the other game in this profile.
  win.webContents.on('will-redirect', (e, url, _inPlace, main) => {
    if (main && destination(url) !== 'game') { e.preventDefault(); offline(); }
  });
  win.webContents.on('did-fail-load', (e, code, _desc, url, main) => {
    if (main && code !== -3 && !url.startsWith('file:')) offline();
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  win.loadURL(GAME);
}

if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((contents, permission, reply, details) => {
    const trusted = contents && destination(contents.getURL()) === 'game'
      && details.requestingUrl?.startsWith(SITE + '/');
    const audio = permission === 'media' && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio';
    reply(!!trusted && (audio || ['pointerLock', 'fullscreen', 'keyboardLock'].includes(permission)));
  });
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
