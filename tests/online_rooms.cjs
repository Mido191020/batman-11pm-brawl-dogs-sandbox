'use strict';

/**
 * 2-4P room life cycle, guest smoothing, the offline win and the painted scene,
 * executed against the ACTUAL code in worker/src/index.js and index.html.
 *
 * Covers:
 *  - a third and fourth player may arrive while two others are already fighting
 *  - waiting players hear no hits or snapshots, and join the next round
 *  - a dropped guest gets the same seat back, and nobody else can take it over
 *  - silent phones leave a full room; clients that never ping are left alone
 *  - rivals glide between host positions at an even speed under network jitter
 *  - winning an offline match reaches the end screen
 *  - the scenery is painted once, not on every frame
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r/g, '');
const worker = fs.readFileSync(path.join(ROOT, 'worker/src/index.js'), 'utf8').replace(/\r/g, '');

function between(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a + 1);
  if (a < 0 || b < 0) throw new Error(`Missing block: ${from} -> ${to}`);
  return src.slice(a, b);
}

// ---------------------------------------------------------------- real room
class Socket {
  constructor() { this.meta = null; this.inbox = []; this.closed = null; }
  accept() {}
  send(raw) { this.inbox.push(JSON.parse(raw)); }
  close(code, reason) { this.closed = { code, reason }; }
  deserializeAttachment() { return this.meta ? structuredClone(this.meta) : null; }
  serializeAttachment(value) { this.meta = structuredClone(value); }
  got(type) { return this.inbox.filter(m => m.type === type); }
}

function openRoom() {
  const clock = { now: 1_000_000 };
  const Room = vm.runInNewContext(
    between(worker, 'function sanitizeRoomCode', 'export default').replace('export class', 'class') + '\nBrawlRoom', {
      DurableObject: class {}, URL, WeakMap, Date: { now: () => clock.now },
      Response: class { constructor(body, init = {}) { this.status = init.status ?? 200; this.webSocket = init.webSocket; } },
      WebSocketPair: class { constructor() { this[0] = new Socket(); this[1] = new Socket(); } }
    });
  const room = new Room(), sockets = [];
  room.ctx = { getWebSockets: () => sockets.slice(), acceptWebSocket: ws => sockets.push(ws) };
  return {
    clock, sockets,
    async join(sid) {
      const before = sockets.length;
      const res = await room.fetch({ url: `https://room.test/room/TEST${sid ? `?sid=${sid}` : ''}`, headers: { get: () => 'websocket' } });
      assert.equal(res.status, 101);
      return sockets.length > before ? sockets.at(-1) : null;
    },
    say: (ws, msg) => room.webSocketMessage(ws, JSON.stringify(msg)),
    leave: ws => room.webSocketClose(ws)
  };
}
const sidOf = n => `seat${n}`.padEnd(12, '0');

async function roomChecks() {
  // Two fight, two more arrive.
  let r = openRoom();
  const host = await r.join(sidOf(1)), second = await r.join(sidOf(2));
  await r.say(host, { type: 'start', arena: 'neon_helipad', seed: 7 });
  const third = await r.join(sidOf(3)), fourth = await r.join(sidOf(4));
  assert(third && fourth, 'late players must be let in');
  assert.deepEqual([third, fourth].map(s => s.got('welcome')[0].pid), ['p3', 'p4']);
  assert.equal(await r.join(sidOf(5)), null, 'a fifth player must be refused');
  assert.deepEqual(host.got('room_state').at(-1).players.map(p => p.playing), [true, true, false, false]);

  await r.say(host, { type: 'state', t: 1, fighters: [] });
  await r.say(host, { type: 'event', kind: 'fx' });
  await r.say(third, { type: 'input', seq: 1 });
  assert.equal(second.got('state').length, 1);
  assert.equal(third.got('state').length + third.got('event').length, 0, 'waiting players must not hear this round');
  assert.equal(host.got('input').length, 0, 'waiting players must not send input');

  await r.say(host, { type: 'event', kind: 'match_end' });
  await r.say(host, { type: 'start', arena: 'gotham_tower', seed: 8 });
  for (const ws of [host, second, third, fourth])
    assert.deepEqual(ws.got('start').at(-1).players.map(p => p.pid), ['p1', 'p2', 'p3', 'p4']);
  for (const ws of [host, second, third, fourth])
    assert(!JSON.stringify(ws.inbox).includes('seat'), 'tab ids must stay on the server');

  // Drop and come back.
  await r.leave(third);
  assert.equal(host.got('peer_left').at(-1).pid, 'p3');
  const back = await r.join(sidOf(3));
  assert.equal(back.got('welcome')[0].pid, 'p3', 'a dropped player keeps the seat');
  assert.equal(back.got('resume')[0]?.players.length, 4, 'the returning player gets the running match');
  assert.equal(host.got('peer_back')[0].pid, 'p3');
  await r.say(back, { type: 'input', seq: 9 });
  assert.equal(host.got('input').at(-1).pid, 'p3');
  await r.leave(fourth);
  const stranger = await r.join(sidOf(9));
  assert.equal(stranger.got('resume').length, 0, 'a stranger must not inherit a fighter');

  // A page reload arrives before the old socket has closed.
  const reloaded = await r.join(sidOf(2));
  assert.equal(reloaded.got('resume')[0]?.players.length, 4, 'the returning player gets the running match');
  assert.equal(second.closed.reason, 'Replaced');

  // One fighter left means the match is over for everyone.
  r = openRoom();
  const a = await r.join(sidOf(1)), b = await r.join(sidOf(2));
  await r.say(a, { type: 'start' });
  const c = await r.join(sidOf(3));
  await r.leave(b);
  assert.equal(a.deserializeAttachment().inMatch, false, 'a watcher is not an opponent');
  await r.say(a, { type: 'event', kind: 'match_end' });
  await r.say(a, { type: 'start' });
  assert.equal(c.got('start').length, 1);

  // Dead phones free their seat. Older clients send no tab id and never ping.
  r = openRoom();
  const live = await r.join(sidOf(1)), dead = await r.join(sidOf(2)), older = await r.join();
  await r.join(sidOf(4));
  for (let i = 0; i < 8; i++) { r.clock.now += 5000; await r.say(live, { type: 'ping', t: i }); }
  assert.equal(dead.closed?.reason, 'Timed out', 'a silent phone must free its seat');
  assert.equal(older.closed, null, 'an older client must not be timed out');
  assert(await r.join(sidOf(5)), 'the freed seat is usable');
  console.log('PASS late join, next round, seat resume, stranger, reload, watcher and ghost seats');
}

// ------------------------------------------------------------ guest smoothing
function smoothingChecks() {
  const code = between(html, '  function noteGuestSnapshot(', '  // Where we drew ourselves');
  const net = vm.runInNewContext(
    `let guestSnaps=[],guestClockSamples=[],guestClockOffset=null,guestPlayT=null,guestJitterMs=0;${code}
     ({note:noteGuestSnapshot,step:stepGuestPlayback,pose:guestRemotePose,time:()=>guestPlayT})`);
  // The host runs right at 300 units/s. Packets take 60ms plus 0-45ms of jitter.
  let seed = 5;
  const jitter = () => { seed = (seed * 16807) % 2147483647; return (seed % 1000) / 1000 * 45; };
  const mail = [];
  let last = 0;
  for (let t = 0; t < 4000; t += 1000 / 30) {
    last = Math.max(last, t + 60 + jitter());
    mail.push({ at: last, msg: { t, fighters: [['p2', 100 + t * 0.3, 420, 300, 0, 0, 0, 0, 0, 0, 2]] } });
  }
  const steps = [];
  let before = null;
  for (let now = 0; now < 4000; now += 1000 / 60) {
    while (mail.length && mail[0].at <= now) { const { at, msg } = mail.shift(); net.note(msg, at); }
    net.step(now, 1 / 60);
    const pose = net.pose('p2');
    if (pose && before !== null && now > 1000) steps.push(pose.x - before);
    before = pose ? pose.x : null;
  }
  assert(steps.length > 150);
  // An even glide is 5 units a step.
  assert(Math.min(...steps) > 3.6 && Math.max(...steps) < 6.4, `uneven glide ${Math.min(...steps)}..${Math.max(...steps)}`);
  assert.equal(net.pose('nobody'), null);
  const shown = net.time();
  net.note({ t: 10, fighters: [] }, 5000);
  net.step(4000, 1 / 60);
  assert(net.time() >= shown, 'an old packet must not rewind rivals');
  console.log('PASS rivals glide evenly under jitter');
}

// ---------------------------------------------------------------- offline win
function winChecks() {
  const code = between(html, '  function finishMatch(winner, reason) {', '  function checkMatchEnd() {');
  const nodes = {};
  const node = id => nodes[id] || (nodes[id] = {
    textContent: '', hidden: id === 'end',
    classList: { add() { nodes[id].hidden = true; }, remove() { nodes[id].hidden = false; }, toggle(name, on) { nodes[id][name] = on; } }
  });
  const suit = { id: 'vigilante', name: 'Night Vigilante', img: 'x', cost: 0 };
  const rivalry = {};
  const noop = () => {};
  const env = {
    document: { body: node('body'), getElementById: node }, window: {},
    onlineMode: false, onlineRole: null, onlineWs: null, selectedMode: 'tournament', roundStage: 2, gameState: 'playing',
    storyActive: false, storyCurrentChapter: 1, storyLostLast: {}, storyBossPhase2: false,
    lastWasStory: false, lastStoryChapter: 1, lastMatchCoins: 0, lastWinnerName: '', lastWinnerLine: '',
    DIFFICULTY_SETTINGS: { normal: { coinMult: 1 } }, COSTUMES: [suit], FLAIR_SHOP: [],
    playerStats: { hits: 3, parries: 1, kos: 2 },
    fighters: [{ id: 'player', isPlayer: true, name: 'Me', costume: suit }, { id: 'b1', name: 'Malak', costume: suit }],
    profile: { difficulty: 'normal', coins: 0, crowns: 0, streak: 0, missions: { wins: { progress: 0 } }, arenaWins: {}, career: {}, flair: [], leaderboard: [], unlocked: ['vigilante'] },
    hudTop: node('hud'), touchControls: node('touch'), endOverlay: node('end'), copyToast: node('toast'),
    getRivalry: name => rivalry[name] || (rivalry[name] = { w: 0, l: 0, last: 'bot' }),
    getActiveArena: () => ({ id: 'gotham_tower', name: 'Clocktower' }), getEquippedCostume: () => suit,
    resetInputs: noop, sfxCrown: noop, sfxVictory: noop, sfxDefeat: noop, saveProfile: noop, syncLobbyUI: noop,
    renderMissions: noop, rebuildArenaVisuals: noop, syncOnlineEndScreen: noop
  };
  const finish = vm.runInNewContext(`${code}\nfinishMatch`, env);
  // An ordinary win first: this is the case that used to freeze the game.
  rivalry.Malak = { w: 0, l: 0, last: '' };
  assert.doesNotThrow(() => finish(env.fighters[0], 'Last bat standing'), 'an offline win must not crash');
  assert.equal(node('end').hidden, false, 'the end screen must open');
  assert.doesNotMatch(node('endRewardBanner').textContent, /REVENGE/);
  assert.equal(node('endResult').textContent, 'You won!');
  // finishMatch() answers once per match, so each case below is a new match.
  env.gameState = 'playing';
  rivalry.Malak.last = 'bot';
  finish(env.fighters[0], 'Last bat standing');
  assert.match(node('endRewardBanner').textContent, /REVENGE \+15/);
  assert.equal(rivalry.Malak.last, 'player');
  env.gameState = 'playing';
  finish(env.fighters[1], 'Took the crown');
  assert.equal(node('endResult').textContent, 'You lost');
  assert.equal(node('endWinnerName').textContent, 'Malak wins');
  console.log('PASS offline win reaches the end screen, with and without the revenge bonus');
}

// --------------------------------------------------------------- painted scene
function sceneChecks() {
  const code = between(html, '  const SCENE_LOOK = {', '  // The signal lamp is a sprite');
  let made = 0;
  const copies = [];
  const brush = new Proxy({}, { get: (_, key) => key === 'createLinearGradient' || key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {} });
  const ctx = { setTransform() {}, drawImage: (...args) => copies.push(args) };
  const env = {
    WORLD_W: 1000, WORLD_H: 560, canvas: { width: 1280, height: 720 }, dpr: 1, ctx, arena: 'gotham_tower', cat: false,
    farSkylineCanvas: {}, midSkylineCanvas: {},
    getActiveArena: () => ({ id: env.arena, hasLightning: env.arena === 'storm_spire' }), isCatwomanPov: () => env.cat,
    document: { createElement() { made++; return { getContext: () => brush }; } }
  };
  const show = vm.runInNewContext(`${code}\ndrawScenePlate`, env);
  const frame = (shake = 0, roaming = false, cam = 500) => { copies.length = 0; assert.equal(show(1.28, 0, 1.6, cam, shake, shake, roaming, null), true); return copies.slice(); };
  for (let i = 0; i < 60; i++) frame(i % 7);
  assert.equal(made, 1, 'the scene must be painted once, not per frame');
  for (const shake of [-500, 500]) {
    const [[plate, x, y]] = frame(shake);
    assert(x <= 0 && y <= 0 && x + plate.width >= 1280 && y + plate.height >= 720, 'shake must never uncover an edge');
  }
  env.arena = 'storm_spire'; frame(); env.cat = true; frame(); env.canvas.width = 1000; frame();
  assert.equal(made, 4, 'a new arena, suit or screen size repaints it');
  made = 0;
  const left = frame(0, true, 310), right = frame(0, true, 690);
  assert.equal(made, 2, 'a following camera uses a far and a near sheet');
  assert(Math.abs(right[1][1] - left[1][1]) !== Math.abs(right[0][1] - left[0][1]), 'near and far city must move apart');
  console.log('PASS scene painted once, repainted on change, safe under shake');
}

roomChecks().then(() => { smoothingChecks(); winChecks(); sceneChecks(); })
  .catch(error => { console.error(error); process.exitCode = 1; });
