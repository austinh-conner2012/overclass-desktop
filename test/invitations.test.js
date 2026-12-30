const test = require('node:test');
const assert = require('node:assert/strict');
const { connect, invitations, launchLobby, achievements } = require('../steam');

function setup(t, argv = []) {
  const events = {}, lobbyData = new Map(), calls = [], clock = {now:500};
  const lobby = {
    id:91n,
    getOwner:()=>({steamId64:32n}),
    getData:key=>lobbyData.get(key),
    setData:(key,value)=>{lobbyData.set(key,value);return true;},
    deleteData:key=>lobbyData.delete(key),
    setJoinable:value=>calls.push(['joinable',value]),
    leave:()=>calls.push('left'),
    openInviteDialog:()=>calls.push('picker'),
  };
  const client = {
    localplayer:{getSteamId:()=>({steamId64:55n})},
    callback:{
      SteamCallback:{GameLobbyJoinRequested:8,SteamServersDisconnected:2},
      register(name,fn){events[name]=fn;return {disconnect(){delete events[name];}};},
    },
    matchmaking:{
      LobbyType:{Private:0},
      async createLobby(type,count){calls.push(['create',type,count]);return lobby;},
      async joinLobby(id){calls.push(['join',id]);return lobby;},
    },
  };
  const api = invitations(client, argv, ()=>clock.now);
  t.after(()=>api.dispose());
  return {api, clock, lobbyData, calls, events, client, lobby};
}

test('only a decimal Steam lobby launch request is parsed', () => {
  assert.equal(launchLobby(['app','+connect_lobby','91']),91n);
  for (const id of [undefined, '-1', '0', '1e5', '0006', 'https://example.invalid/', '18446744073709551616'])
    assert.equal(launchLobby(['+connect_lobby',id]),null);
  assert.equal(launchLobby(['91']),null);
});

test('the picker reuses a private lobby and never publishes a player identity, home or private world', async t => {
  const {api,lobbyData,calls,events}=setup(t);
  for (const room of ['home/player','capital/XX','creative','teams','duel','orbit/00002','orbit/1234567','story','orbit/1\n',null,['ocean']])
    assert.equal(await api.invite(room),false);
  assert.deepEqual(calls,[]);
  assert.equal(await api.invite('orbit/2'),true);
  assert.equal(await api.invite('orbit/2'),true);
  assert.deepEqual(calls,[['create',0,8],'picker','picker']);
  assert.deepEqual([...lobbyData],[['crown-room','orbit/2'],['crown-until','600500']]);
  events[2]();
  assert.equal(lobbyData.has('crown-room'),false);
  assert.deepEqual(calls.slice(-2),[['joinable',false],'left']);
  api.dispose();
  assert.deepEqual(events,{});
});

test('an interrupted picker never appears for the former world, and failed metadata writes close the lobby',async t=>{
  const {api,lobby,calls,client}=setup(t);
  let release;
  client.matchmaking.createLobby=()=>new Promise(resolve=>release=resolve);
  const request=api.invite('ocean');
  assert.equal(await api.invite('sky'),false);
  api.end();
  release(lobby);
  assert.equal(await request,false);
  assert.deepEqual(calls,['left']);
  client.matchmaking.createLobby=async()=>lobby;
  lobby.setData=()=>false;
  assert.equal(await api.invite('sky'),false);
  assert.equal(calls.includes('picker'),false);
});

test('an accepted launch needs a separate review and cannot be replayed',async t=>{
  const {api,calls,lobbyData}=setup(t,['+connect_lobby','91']);
  lobbyData.set('crown-room','orbit/1');lobbyData.set('crown-until','60500');
  const key = api.pending();
  assert.ok(key);
  assert.equal(await api.review(key+1),null);
  assert.deepEqual(calls,[]);
  assert.deepEqual(await api.review(key),{room:'orbit/1',until:60500});
  assert.deepEqual(calls,[['join',91n],'left']);
  assert.equal(api.pending(),0);
  assert.equal(await api.review(key),null);
});

test('a callback is deduplicated, declined locally and superseded or expired without joining', async t=>{
  const {api,calls,events,clock}=setup(t);
  const invite = id=>events[8]({lobby_steam_id:id,friend_steam_id:32n});
  invite(91n);
  const key=api.pending();
  invite(91n);
  assert.equal(api.pending(),key);
  invite(92n);
  assert.notEqual(api.pending(),key);
  assert.equal(await api.review(key),null);
  api.decline(api.pending());
  assert.equal(api.pending(),0);
  invite(93n);
  const stale=api.pending();
  clock.now+=600000;
  assert.equal(await api.review(stale),null);
  assert.deepEqual(calls,[]);
});

test('Steam lobby owner changes, malformed room codes and expired destinations never reach the game',async t=>{
  const {api,lobby,lobbyData,calls,events}=setup(t);
  events[8]({lobby_steam_id:91n,friend_steam_id:123n});
  const key=api.pending();
  lobbyData.set('crown-room','sky');lobbyData.set('crown-until','60500');
  assert.equal(await api.review(key),null);
  lobby.getOwner=()=>({steamId64:123n});
  lobbyData.set('crown-room','home/victim');
  assert.equal(await api.review(key),null);
  lobbyData.set('crown-room','sky');
  lobbyData.set('crown-until','400');
  assert.equal(await api.review(key),null);
  assert.equal(calls.filter(c=>c==='left').length,3);
});

test('only game origin top frames can trigger Steam, failed stat storage is retried even after activation',async()=>{
  const ipc={}, calls=[], registry={};
  const top={url:'https://overclasshq.com/crown-of-seams'};
  const event={senderFrame:top,sender:{mainFrame:top}};
  const client={
    localplayer:{getSteamId:()=>({steamId64:12n}),getName:()=>'test'},
    achievement:{isActivated:key=>calls.includes(key),activate:key=>{calls.push(key);return true;}},
    overlay:{Dialog:{Achievements:6},activateDialog:kind=>calls.push(kind)},
    stats:{store:()=>false},
  };
  connect(client,{handle:(name,fn)=>ipc[name]=fn,on(){}},{once:(name,fn)=>registry[name]=fn});
  for (const op of ['award','achievements','invite','endInvite','pending','review','decline']) {
    assert.throws(()=>ipc['crown:'+op]({...event,senderFrame:{url:top.url}}),/Invalid caller/);
  }
  assert.equal(ipc['crown:award'](event,achievements[0]),false);
  client.stats.store=()=>true;
  assert.equal(ipc['crown:award'](event,achievements[0]),true);
  assert.equal(ipc['crown:award'](event,'unknown'),false);
  assert.equal(ipc['crown:achievements'](event),true);
  assert.deepEqual(calls,[achievements[0],6]);
  assert.equal(await ipc['crown:invite'](event,'ocean'),false);
  registry['before-quit']();
});
