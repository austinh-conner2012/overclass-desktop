const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { storyCloud, connect } = require('../steam');

const pack = (day) => gzipSync(JSON.stringify({ day })).toString('base64');
const id = (text) => createHash('sha256').update(text).digest('base64');

function machine() {
  const files = new Map();
  const sdk = {
    isEnabledForApp: () => true,
    isEnabledForAccount: () => true,
    fileExists: (k) => files.has(k),
    readFile: (k) => files.get(k),
    writeFile: (k, v) => !!files.set(k, v),
  };
  return { files, sdk, cloud: storyCloud(sdk) };
}

test('a previous-client file is readable, the legacy reader keeps working and no extra cloud file is used', () => {
  const { files, cloud } = machine();
  const key = 'story-3.json';
  files.set(key, JSON.stringify({ revision: 12, data: pack(3) }));
  const legacy = cloud.read(2);
  assert.deepEqual(legacy.parents, []);
  assert.equal(cloud.write(2, 12, pack(9), id(legacy.data)).revision, 13);
  const oldReader = JSON.parse(files.get(key));
  assert.equal(oldReader.data, pack(9));
  assert.equal(oldReader.revision, 13);
  assert.deepEqual(cloud.read(2).parents, [id(pack(3))]);
  assert.equal(cloud.write(2, 13, pack(10)).revision, 14);
  assert.deepEqual(cloud.read(2).parents, [id(pack(9)), id(pack(3))]);
  assert.equal(files.size, 1);
});

test('a cloud file swapped at the same revision after preflight stops the write', () => {
  const { files, cloud } = machine();
  cloud.write(1, 0, pack(1), '');
  const checked = cloud.read(1);
  const other = JSON.stringify({ revision: 1, data: pack(7) });
  files.set('story-2.json', other);
  assert.deepEqual(cloud.write(1, checked.revision, pack(4), id(checked.data)), { error: 'conflict' });
  assert.equal(files.get('story-2.json'), other);
});

test('an acknowledged but uncommitted local Steam write is not reported as a success', () => {
  const { cloud, sdk } = machine();
  cloud.write(1, 0, pack(3));
  sdk.writeFile = () => true;
  assert.deepEqual(cloud.write(1, 1, pack(4)), { error: 'conflict' });
  assert.equal(cloud.read(1).data, pack(3));
});

test('only bounded parent fingerprints are retained, with no stale IDs from damaged metadata', () => {
  const { cloud, files } = machine();
  files.set('story-1.json', JSON.stringify({ revision: 1, data: pack(1), parents: ['invalid'] }));
  assert.deepEqual(cloud.read(0).parents, []);
  for (let n = 1; n <= 144; n++) assert.equal(cloud.write(0, n, pack(n + 1)).revision, n + 1);
  const result = cloud.read(0);
  assert.equal(result.parents.length, 128);
  assert.equal(result.parents[0], id(pack(144)));
  assert.equal(result.parents[127], id(pack(17)));
  assert.deepEqual(Object.keys(result).sort(), ['data', 'parents', 'revision']);
});

function session() {
  const { sdk, files } = machine();
  const handlers = {},
    ids = {},
    clicks = [],
    account = { id: 100n };
  const client = {
    cloud: sdk,
    localplayer: { getSteamId: () => ({ steamId64: account.id }), getName: () => 'Player' },
    achievement: {
      isActivated: () => false,
      activate: () => {
        clicks.push('award');
        return true;
      },
    },
    matchmaking: { LobbyType: { Private: 1 }, createLobby: () => null },
  };
  const event = { senderFrame: { url: 'https://overclasshq.com/crown-of-seams/index.html' }, sender: {} };
  event.sender.mainFrame = event.senderFrame;
  let cleanup;
  connect(
    client,
    {
      handle: (n, f) => {
        handlers[n] = f;
      },
      on: (n, f) => {
        ids[n] = f;
      },
    },
    {
      once: (_, f) => {
        cleanup = f;
      },
    },
  );
  const call = (method, ...args) => handlers['crown:' + method](event, ...args);
  const who = () => {
    ids['crown:identity'](event);
    return event.returnValue;
  };
  return { files, call, who, clicks, account, client, cleanup };
}

test('unreadable cloud files are distinguishable from missing or disabled sync and remain untouched', () => {
  const { files, call, cleanup } = session();
  assert.deepEqual(call('read', 0), { revision: 0, data: null });
  for (const damaged of ['{', 'null', '{}', '{"revision":1,"data":"bad"}']) {
    files.set('story-1.json', damaged);
    assert.deepEqual(call('read', 0), { error: 'damaged' });
    assert.throws(() => call('write', 0, 0, pack(2)), /Unreadable/);
    assert.equal(files.get('story-1.json'), damaged);
  }
  cleanup();
});

test('an account change blocks open-window awards and saves until restart', () => {
  const { files, call, who, account, clicks, cleanup } = session();
  assert.equal(who().steamId, '100');
  call('write', 0, 0, pack(1), '');
  const previous = files.get('story-1.json');
  account.id = 200n;
  assert.throws(() => call('read', 0), /account changed/);
  assert.throws(() => call('write', 0, 1, pack(2)), /account changed/);
  assert.throws(() => call('award', 'WIN_THE_CROWN'), /account changed/);
  assert.throws(() => call('pending'), /account changed/);
  assert.equal(who(), null);
  assert.deepEqual(clicks, []);
  account.id = 100n;
  assert.throws(() => call('read', 0), /account changed/);
  assert.equal(files.get('story-1.json'), previous);
  cleanup();
});

test('late Steam invitations never open for a different user', async () => {
  const { client, call, account, clicks, cleanup } = session();
  let resolve;
  client.matchmaking.createLobby = () =>
    new Promise((r) => {
      resolve = r;
    });
  const picking = call('invite', 'orbit/4');
  account.id = 200n;
  resolve({
    leave: () => clicks.push('left'),
    openInviteDialog: () => clicks.push('picker'),
    setData: () => true,
  });
  assert.equal(await picking, false);
  assert.deepEqual(clicks, ['left']);
  cleanup();
});

test('a temporary Steam join failure permits retry without consuming the invite twice', async () => {
  const { invitations } = require('../steam');
  let attempts = 0,
    leaves = 0;
  const client = {
    localplayer: { getSteamId: () => ({ steamId64: 100n }) },
    callback: { SteamCallback: {}, register: () => ({ disconnect() {} }) },
    matchmaking: {
      async joinLobby(id) {
        if (++attempts === 1) throw Error('offline');
        return {
          id,
          getOwner: () => ({ steamId64: 200n }),
          getData: (key) => (key === 'crown-until' ? '51000' : 'ocean'),
          leave() {
            leaves++;
          },
        };
      },
    },
  };
  const inbox = invitations(client, ['game', '+connect_lobby', '581'], () => 1000);
  const key = inbox.pending();
  assert.ok(key);
  assert.equal(await inbox.review(key), null);
  assert.equal(inbox.pending(), key);
  assert.deepEqual(await inbox.review(key), { room: 'ocean', until: 51000 });
  assert.equal(inbox.pending(), 0);
  assert.equal(await inbox.review(key), null);
  assert.equal(attempts, 2);
  assert.equal(leaves, 1);
  inbox.dispose();
});
