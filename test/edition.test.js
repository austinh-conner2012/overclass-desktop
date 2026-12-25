const test = require('node:test');
const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const { storyCloud, connect, bundledFile } = require('../steam');
test('the installed game serves its own assets and leaves site pages alone', () => {
  const root = 'https://overclasshq.com/crown-of-seams/';
  assert.equal(bundledFile(root+'sound/greenhold.mp3'), 'sound/greenhold.mp3');
  assert.equal(bundledFile(root+'version.json?t=5'), 'version.json');
  for (const url of [root+'../login',root+'%2e%2e/main.js',root+'%2fmain.js','https://x.example/crown-of-seams/index.html',root.slice(0,-1)]) assert.equal(bundledFile(url),undefined);
});
test('three distinct slots, stale saves, quota, disabled sync and failed writes', () => {
  const map = new Map();
  const api = { isEnabledForAccount:()=>true, isEnabledForApp:()=>true,
    readFile:k=>map.get(k), fileExists:k=>map.has(k), writeFile:(k,v)=>!!map.set(k,v) };
  const a = storyCloud(api), b = storyCloud(api);
  const pack = i => gzipSync(JSON.stringify({day:i})).toString('base64');
  for (let i=0;i<3;i++) {
    assert.equal(a.read(i).revision,0);
    assert.equal(a.write(i,0,pack(i)).revision,1);
    assert.equal(b.read(i).data,pack(i));
    assert.equal(b.write(i,0,pack(45)).error,'conflict');
  }
  assert.equal(map.size,3);
  assert.throws(()=>a.read(3)); assert.throws(()=>a.write(0,1,'bad'));
  assert.equal(b.write(1,1,'x'.repeat(7*1024*1024)).error,'too-large');
  api.writeFile=()=>false; assert.throws(()=>a.write(1,1,pack(3)));
  api.isEnabledForApp=()=>false; assert.throws(()=>a.read(1));
});
test('the game origin alone gets tickets and approved milestone IDs', async () => {
  const handlers = {}, calls=[];
  const event={senderFrame:{url:'https://overclasshq.com/login'},sender:{}};
  event.sender.mainFrame=event.senderFrame;
  let exit;
  connect({ localplayer:{getSteamId:()=>({steamId64:123n}),getName:()=>'Hero'},
    auth:{getAuthTicketForWebApi: async identity=>({getBytes:()=>Buffer.from(identity),cancel:()=>calls.push('cancel')})},
    achievement:{isActivated:()=>false,activate:key=>calls.push(key)} },
    {handle:(id,fn)=>handlers[id]=fn,on:()=>{}},{once:(_,cb)=>exit=cb});
  const val=await handlers['crown:ticket'](event); assert.equal(Buffer.from(val,'hex').toString(),'overclass');
  handlers['crown:award'](event,'BREAK_THE_BARS'); handlers['crown:award'](event,'other');
  event.senderFrame.url='https://other.invalid/login';
  assert.throws(()=>handlers['crown:ticket'](event));
  exit();assert.deepEqual(calls,['BREAK_THE_BARS','cancel']);
});

test('local crash summaries never contain a URL, memory or an untrusted string', () => {
  const { crashSummary } = require('../steam');
  const at = new Date().toISOString();
  assert.deepEqual(crashSummary('oom',at),{at,reason:'oom'});
  assert.equal(crashSummary('secret/user/path',at).reason,'abnormal-exit');
  assert.equal(crashSummary('crashed','player name'),null);
});

test('an unreachable site cannot prevent booting the installed game', async () => {
  const { installBundle } = require('../steam');
  let handle, online = false;
  const local = 'https://overclasshq.com/crown-of-seams';
  const session = { protocol: { handle(scheme,fn) { assert.equal(scheme,'https'); handle=fn; } } };
  const net = { fetch:async (url, options) => {
    if (typeof url === 'string' && url.startsWith('file:')) return new Response('bundled');
    assert.ok(options.bypassCustomProtocolHandlers);
    if (!online) throw new TypeError('offline');
    return new Response('account');
  } };
  installBundle(session,net,'/game');
  const redirect = await handle(new Request(local));
  const target = redirect.headers.get('location');
  assert.equal(target,local+'/index.html');
  assert.equal(await (await handle(new Request(target))).text(),'bundled');
  online = true;
  assert.equal(await (await handle(new Request(local))).text(),'account');
  assert.equal(await (await handle(new Request(local+'/game.hash.js'))).text(),'bundled');
  installBundle(session,net,'/game',true);
  assert.equal((await handle(new Request(local))).headers.get('location'),target);
});
