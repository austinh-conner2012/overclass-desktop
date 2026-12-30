// What the game page can ask the desktop app for: the VSync setting (applied by restarting the app),
// its version, Check for updates, and the window's size.
const { contextBridge, ipcRenderer } = require('electron');

const edition = location.origin === 'https://overclasshq.com' && ipcRenderer.sendSync('crown:edition');
const steam = edition === 'steam'
  ? ipcRenderer.sendSync('crown:identity') : null;
if (steam) contextBridge.exposeInMainWorld('OverclassSteam', {
  ...steam, getAuthTicket: () => ipcRenderer.invoke('crown:ticket'),
});
contextBridge.exposeInMainWorld('overclassDesktop', {
  edition,
  lastCrash: location.origin === 'https://overclasshq.com' ? ipcRenderer.sendSync('crown:crash') : null,
  quit: () => ipcRenderer.invoke('crown:quit'),
  ...(steam ? {
    steamId: steam.steamId,
    award: id => ipcRenderer.invoke('crown:award', id),
    achievements: () => ipcRenderer.invoke('crown:achievements'),
    invitations: {
      invite: room => ipcRenderer.invoke('crown:invite', room),
      end: () => ipcRenderer.invoke('crown:endInvite'),
      pending: () => ipcRenderer.invoke('crown:pending'),
      decline: key => ipcRenderer.invoke('crown:decline', key),
      review: key => ipcRenderer.invoke('crown:review', key),
    },
    story: {
      read: i => ipcRenderer.invoke('crown:read', i),
      write: (i, revision, data, base) => ipcRenderer.invoke('crown:write', i, revision, data, base),
    },
  } : {}),
  getVsync: () => ipcRenderer.invoke('overclass:get-vsync'),
  setVsync: on => ipcRenderer.invoke('overclass:set-vsync', !!on),
  version: () => ipcRenderer.invoke('overclass:version'),
  checkForUpdates: () => ipcRenderer.invoke('overclass:check-updates'),
  windowSizes: () => ipcRenderer.invoke('overclass:window-sizes'),              // Settings → Graphics → Window size
  setWindowSize: size => ipcRenderer.invoke('overclass:set-window-size', String(size)),
});
