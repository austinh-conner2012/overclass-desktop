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

// The lobby is a short-lived envelope for a public world, never a game
// session. Only native Steam callbacks and launch arguments can supply its ID.
const lifetime = 10 * 60 * 1000;
const publicRoom = room => typeof room === 'string' &&
  /^(?:orbit\/(?:0|[1-9]\d{0,5})|ocean|ruins|sky|ancient|time|dying)$/.test(room);
function launchLobby(argv) {
  const index = argv.indexOf('+connect_lobby');
  const value = index < 0 ? '' : argv[index + 1];
  return /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn ? BigInt(value) : null;
}
function invitations(client, argv, now = Date.now) {
  const mm = client.matchmaking;
  let ticket = 0, host = null, incoming = null, generation = 0, receiving = false, opening = false;
  const leave = lobby => { try { lobby?.leave(); } catch { /* Steam closed */ } };
  // Do not strand the Social menu on a lost Steam connection. If the
  // native request completes late, leave that lobby without opening it.
  function bounded(request) {
    let timer, expired = false;
    return Promise.race([
      request.then(lobby => { if (expired) leave(lobby); return lobby; }),
      new Promise((_, reject) => {
        timer = setTimeout(() => { expired = true; reject(Error('Steam timeout')); }, 12000);
        timer.unref();
      }),
    ]).finally(() => clearTimeout(timer));
  }
  function end() {
    generation++;
    if (host) {
      const old = host;
      host = null;
      clearTimeout(old.timer);
      try { old.lobby.setJoinable(false); } catch { /* offline */ }
      try { old.lobby.deleteData('crown-room'); } catch { /* offline */ }
      leave(old.lobby);
    }
  }
  function request(id, from) {
    if (typeof id !== 'bigint' || id <= 0n || id === host?.lobby.id || id === incoming?.id) return;
    incoming = { id, from, key: ++ticket, until: now() + lifetime };
  }
  function pending() {
    if (incoming && now() >= incoming.until) incoming = null;
    return incoming?.key || 0;
  }
  function decline(key) {
    if (key && key === pending()) incoming = null;
  }
  async function invite(room) {
    if (!publicRoom(room) || !mm || opening || receiving) return false;
    opening = true;
    try {
      if (host && (host.room !== room || host.until <= now())) end();
      if (!host) {
        const gen = generation;
        const lobby = await bounded(mm.createLobby(mm.LobbyType.Private, 8));
        if (gen !== generation) { leave(lobby); return false; }
        const until = now() + lifetime;
        host = { lobby, room, until, timer:setTimeout(end, lifetime) };
        host.timer.unref();
        if (!lobby.setData('crown-room', room) || !lobby.setData('crown-until', String(until))) {
          end(); return false;
        }
      }
      host.lobby.openInviteDialog();
      return true;
    } catch { end(); return false; }
    finally { opening = false; }
  }
  async function review(key) {
    if (receiving || opening || !mm || !key || key !== pending()) return null;
    receiving = true;
    const current = incoming;
    let lobby;
    try {
      lobby = await bounded(mm.joinLobby(current.id));
      if (pending() !== key || lobby.id !== current.id) return null;
      const owner = lobby.getOwner().steamId64;
      if ((current.from && owner !== current.from) || owner === client.localplayer.getSteamId().steamId64) return null;
      const room = lobby.getData('crown-room'), until = Number(lobby.getData('crown-until'));
      if (!publicRoom(room) || !Number.isSafeInteger(until) || until <= now() || until > now() + lifetime + 60000) return null;
      decline(key);
      return { room, until:Math.min(current.until, until) };
    } catch { return null; }
    finally { leave(lobby); receiving = false; }
  }
  const hooks = [];
  if (mm && client.callback) {
    const cb = client.callback;
    hooks.push(cb.register(cb.SteamCallback.GameLobbyJoinRequested, e => request(e.lobby_steam_id, e.friend_steam_id)));
    hooks.push(cb.register(cb.SteamCallback.SteamServersDisconnected, end));
    request(launchLobby(argv));
  }
  function dispose() {
    incoming = null;
    end();
    for (const h of hooks) h.disconnect();
  }
  return { invite, end, pending, decline, review, dispose };
}

function connect(client, ipcMain, app) {
  const cloud = storyCloud(client.cloud);
  const identity = { steamId: client.localplayer.getSteamId().steamId64.toString(), name: client.localplayer.getName() };
  ipcMain.on('crown:identity', e => { e.returnValue = allowed(e) ? identity : null; });
  const bind = (id, fn) => ipcMain.handle('crown:' + id, (e, ...args) => {
    if (!allowed(e)) throw Error('Invalid caller');
    return fn(...args);
  });
  const inbox = invitations(client, process.argv);
  bind('invite', inbox.invite);
  bind('endInvite', inbox.end);
  bind('pending', inbox.pending);
  bind('decline', inbox.decline);
  bind('review', inbox.review);
  bind('achievements', () => {
    if (!client.overlay) return false;
    client.overlay.activateDialog(client.overlay.Dialog.Achievements);
    return true;
  });
  const tickets = new Set();
  bind('ticket', async () => {
    const ticket = await client.auth.getAuthTicketForWebApi('overclass', 10);
    tickets.add(ticket);
    setTimeout(() => { if (tickets.delete(ticket)) ticket.cancel(); }, 60000).unref();
    return ticket.getBytes().toString('hex');
  });
  app.once('before-quit', () => { inbox.dispose(); for (const t of tickets) t.cancel(); tickets.clear(); });
  bind('read', cloud.read);
  bind('write', cloud.write);
  // A cached activation is not proof that StoreStats accepted a prior write.
  bind('award', id => {
    if (!achievements.includes(id)) return false;
    try {
      if (!client.achievement.isActivated(id) && !client.achievement.activate(id)) return false;
      return client.stats?.store ? client.stats.store() : true;
    } catch { return false; }
  });
}

function crashSummary(reason, at) {
  if (typeof at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at)) return null;
  const known = ['crashed', 'killed', 'oom', 'launch-failed', 'integrity-failure', 'memory-eviction'];
  return { at, reason: known.includes(reason) ? reason : 'abnormal-exit' };
}

module.exports = { invitations, launchLobby, crashSummary, connect, allowed, installBundle, storyCloud, bundledFile, achievements };
