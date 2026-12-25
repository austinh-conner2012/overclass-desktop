const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const achievements = ['BREAK_THE_BARS', 'WIN_THE_CROWN', 'SEAL_THE_NEST', 'FIRST_CHOICE', 'HIGH_KEEP', 'AT_THE_LOOM'];
const origin = 'https://overclasshq.com';
const prefix = '/crown-of-seams/';
const game = origin + prefix.slice(0, -1);

function bundledFile(url) {
  const { origin: source, pathname } = new URL(url);
  if (source !== origin || !pathname.startsWith(prefix)) return;
  const file = pathname.slice(prefix.length);
  if (!/^[a-zA-Z0-9_.-]+(\/[a-zA-Z0-9_.-]+)*$/.test(file) || file.split('/').some(p => p.startsWith('.'))) return;
  return file;
}

// Serve only the contents of the installed game. The account shell can still
// use the live site. It must never hold offline Story hostage to a slow network.
function installBundle(session, net, root, forceOffline = false) {
  session.protocol.handle('https', async req => {
    const file = bundledFile(req.url);
    if (file) {
      try { return await net.fetch(pathToFileURL(join(root, file)).href); }
      catch { return new Response(null, {status:404}); }
    }
    const url = new URL(req.url);
    const shell = url.origin + url.pathname === game && req.method === 'GET';
    if (shell && forceOffline) return Response.redirect(game + '/index.html');
    try {
      const res = await net.fetch(req, { bypassCustomProtocolHandlers:true,
        ...(shell ? {signal: AbortSignal.timeout(4500)} : {}) });
      if (res.ok || !shell) return res;
    } catch (error) { if (!shell) throw error; }
    return Response.redirect(game + '/index.html');
  });
}

// Steam stores only compressed Story slots. Keep device settings, sign-in
// material, the online realm and the server's revisions outside these files.
function storyCloud(cloud) {
  function file(slot) {
    if (![0, 1, 2].includes(slot)) throw Error('Invalid slot');
    if (!cloud.isEnabledForAccount() || !cloud.isEnabledForApp()) throw Error('Cloud disabled');
    return 'story-' + (slot + 1) + '.json';
  }
  function read(slot) {
    const key = file(slot);
    if (!cloud.fileExists(key)) return { revision:0, data:null };
    const row = JSON.parse(cloud.readFile(key));
    if (!Number.isSafeInteger(row.revision) || row.revision <= 0 || !valid(row.data)) throw Error('Unreadable cloud save');
    return row;
  }
  function valid(s) { return typeof s === 'string' && s.length <= 6*1024*1024 && /^H4sI[A-Za-z0-9+/]+=*$/.test(s); }
  function write(slot, expected, data) {
    if (typeof data === 'string' && data.length > 6*1024*1024) return {error:'too-large'};
    if (!valid(data)) throw Error('Invalid checkpoint');
    const previous = read(slot);
    if (previous.revision !== expected) return { error:'conflict' };
    const revision = expected + 1;
    if (!cloud.writeFile(file(slot), JSON.stringify({ revision, data }))) throw Error('Cloud write failed');
    return { revision };
  }
  return { read, write };
}

function allowed(event) {
  const f = event.senderFrame;
  return !!f && f === event.sender.mainFrame && new URL(f.url).origin === origin;
}

function connect(client, ipcMain, app) {
  const cloud = storyCloud(client.cloud);
  const identity = { steamId: client.localplayer.getSteamId().steamId64.toString(), name: client.localplayer.getName() };
  ipcMain.on('crown:identity', e => { e.returnValue = allowed(e) ? identity : null; });
  const bind = (id, fn) => ipcMain.handle('crown:' + id, (e, ...args) => {
    if (!allowed(e)) throw Error('Invalid caller');
    return fn(...args);
  });
  const tickets = new Set();
  bind('ticket', async () => {
    const ticket = await client.auth.getAuthTicketForWebApi('overclass', 10);
    tickets.add(ticket);
    setTimeout(() => { if (tickets.delete(ticket)) ticket.cancel(); }, 60000).unref();
    return ticket.getBytes().toString('hex');
  });
  app.once('before-quit', () => { for (const t of tickets) t.cancel(); tickets.clear(); });
  bind('read', cloud.read);
  bind('write', cloud.write);
  bind('award', id => achievements.includes(id) && (client.achievement.isActivated(id) || client.achievement.activate(id)));
}

function crashSummary(reason, at) {
  if (typeof at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at)) return null;
  const known = ['crashed', 'killed', 'oom', 'launch-failed', 'integrity-failure', 'memory-eviction'];
  return { at, reason: known.includes(reason) ? reason : 'abnormal-exit' };
}

module.exports = { crashSummary, connect, allowed, installBundle, storyCloud, bundledFile, achievements };
