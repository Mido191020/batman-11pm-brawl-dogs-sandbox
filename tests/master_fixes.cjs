'use strict';

/**
 * Regression tests for the bugs of the 2026-12-29 audit.
 * Every test drives the real game script (tests/support/game_vm.cjs) or the real room server.
 * Run one group: node tests/master_fixes.cjs index.html worker/src/index.js "match end"
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadGame } = require('./support/game_vm.cjs');

const ROOT = path.resolve(__dirname, '..');
const file = process.argv[2] || path.join(ROOT, 'index.html');
const workerFile = process.argv[3] || path.join(ROOT, 'worker/src/index.js');
const only = process.argv[4] || '';
const load = options => loadGame({ file, ...options });
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const HEX = /^(#[0-9a-fA-F]{6})?$/;

// A fight past its countdown, with rivals that stand still.
function fight(game, stage = 2, mode = 'tournament') {
  game.run(`updateAI = () => {}; selectedMode = '${mode}'; startMatch(${stage}); introTimer = 0;`);
  return game;
}
// Two seats in a room, without a server. The socket is the stand-in from game_vm.
function online(game, role = 'host', seats = 2) {
  game.run(`updateAI = () => {}; onlineRole = '${role}'; onlineSelfPid = '${role === 'host' ? 'p1' : 'p2'}'; onlineRoomCode = 'TEST'; onlineWs = new WebSocket('ws://x');
    onlinePlayers = [1, 2, 3, 4].slice(0, ${seats}).map(i => ({ pid: 'p' + i, role: i > 1 ? 'guest' : 'host', name: 'Bat ' + i, suit: COSTUMES[i].id, playing: true }));
    startOnlineMatch('storm_spire', onlinePlayers); introTimer = 0;`);
  return game;
}
const json = (game, code) => JSON.parse(game.run(`JSON.stringify(${code})`));

// ------------------------------------------------------------------ match end
test('match end: a finished match pays once, however often it is reported', () => {
  const g = fight(load());
  const before = json(g, '[profile.coins, profile.crowns, profile.missions.wins.progress]');
  g.run(`finishMatch(fighters[0], 'a')`);
  const after = json(g, '[profile.coins, profile.crowns, profile.missions.wins.progress]');
  assert.deepEqual([after[1] - before[1], after[2] - before[2]], [1, 1]);
  g.run(`finishMatch(fighters[0], 'a'); finishMatch(fighters[1], 'b')`);
  assert.deepEqual(json(g, '[profile.coins, profile.crowns, profile.missions.wins.progress]'), after, 'a second report must change nothing');
  assert.equal(g.run('lastWinnerName'), g.run('fighters[0].name'));
});
test('match end: the end check does nothing once the match is over', () => {
  const g = fight(load(), 1);
  g.run(`for (const f of fighters.slice(1)) { f.alive = false; f.stocks = 0; } finishMatch(fighters[0], 'Storm survived'); checkMatchEnd();`);
  assert.equal(g.run('gameState'), 'gameover');
  assert(g.el('transitionOverlay').classList.contains('hidden'), 'no final may open over the end card');
});
test('match end: online numbers start at zero and belong to each player', () => {
  const g = load();
  g.run('playerStats = { hits: 40, parries: 9, kos: 7 }');
  online(g);
  assert.deepEqual(json(g, 'playerStats'), { hits: 0, parries: 0, kos: 0 }, 'an earlier match must not leak in');
  g.run(`{ const [a, b] = fighters; b.invulnTimer = b.parryTimer = 0; applyHit(b, a, 11, 210); a.parryTimer = 0.2; a.invulnTimer = 0; applyHit(b, a, 11, 210); a.lastHitBy = 'p2'; a.stocks = 2; handleRingOut(a); lastNetSnapshotAt = -1e9; sendOnlineHostSnapshot(); }`);
  const rows = g.run('onlineWs').sent.filter(m => m.type === 'state').pop().fighters;
  assert.deepEqual(rows.map(r => r.slice(15, 18)), [[0, 1, 0], [1, 0, 1]], 'hits, counters and knock-outs per seat');
});
test('match end: a guest reads their own numbers from the host', () => {
  const g = online(load(), 'guest');
  const missions = json(g, '[profile.missions.kos.progress, profile.missions.counters.progress]');
  g.run(`guestTargetState = { fighters: [['p1', 0,0,0,0,1,0,0,0,0,1,0,0,0,2, 5, 4, 3], ['p2', 0,0,0,0,1,0,2,0,0,1,0,0,0,2, 9, 2, 1]] };
    finishMatch(fighters[1], 'Last bat standing');`);
  assert.deepEqual(['statHits', 'statParries', 'statKOs'].map(id => g.el(id).textContent), ['9', '2', '1']);
  assert.deepEqual(json(g, '[profile.missions.kos.progress, profile.missions.counters.progress]'), [missions[0] + 1, missions[1] + 2], 'quests count online too');
});
test('match end: the last knock-out still reaches the guests before the result', () => {
  const g = online(load());
  g.run(`lastNetSnapshotAt = performance.now(); { const [a, b] = fighters; b.stocks = 1; b.lastHitBy = 'p1'; b.alive = true; handleRingOut(b); checkMatchEnd(); }`);
  const sent = g.run('onlineWs').sent, end = sent.findIndex(m => m.kind === 'match_end');
  assert(end > 0, 'the result must be sent');
  const last = sent.slice(0, end).filter(m => m.type === 'state').pop();
  assert(last, 'a last picture goes out first');
  assert.equal(last.fighters[0][17], 1);
});
test('match end: the terminal snapshot bypasses backpressure but ordinary snapshots do not', () => {
  const g = online(load());
  g.run('onlineWs.bufferedAmount = 8192; lastNetSnapshotAt = -1e9; sendOnlineHostSnapshot()');
  assert(!g.run('onlineWs').sent.some(m => m.type === 'state'));
  g.run("{ const [a, b] = fighters; a.stocks = 1; a.lastHitBy = 'p2'; handleRingOut(a); checkMatchEnd(); }");
  const sent = g.run('onlineWs').sent;
  const end = sent.findIndex(m => m.kind === 'match_end');
  assert(end >= 0);
  const last = sent.slice(0, end).filter(m => m.type === 'state').pop();
  assert(last, 'the final picture must precede the result even with a full send buffer');
  assert.equal(last.fighters.find(r => r[0] === 'p2')[17], 1);
});
test('match end: the host can start again, also when nothing changed in the room', () => {
  const g = online(load());
  g.run(`finishMatch(fighters[0], 'x'); backToOnlineRoom();`);
  assert.equal(g.el('btnOnlineStart').disabled, false);
  assert.doesNotMatch(g.el('onlineStatus').textContent, /running/);
});
test('match end: a rematch request shows even when the line was hidden', () => {
  const g = online(load());
  g.run(`finishMatch(fighters[0], 'x')`);
  g.el('endRewardBanner').classList.add('hidden');
  g.run(`openOnlineSocket('TEST'); onlineMode = true;`);
  g.run(`onlineWs.onmessage({ data: JSON.stringify({ type: 'event', kind: 'rematch_req', pid: 'p2' }) })`);
  assert.match(g.el('endRewardBanner').textContent, /rematch/i);
  assert(!g.el('endRewardBanner').classList.contains('hidden'));
});
test('match end: the end card names the next thing to buy and opens it', () => {
  const g = fight(load({ save: { coins: 0 } }));
  g.run(`finishMatch(fighters[1], 'x')`);
  const left = 120 - g.run('profile.coins');
  assert.equal(g.el('btnEndGoal').textContent, `${left} coins to unlock Gold Aura Trim → Locker`);
  g.el('btnEndGoal').click();
  assert.deepEqual([g.run('gameState'), g.el('sheetBackdrop').dataset.sheet], ['lobby', 'suits']);
  const rich = fight(load({ save: { coins: 900 } }));
  rich.run(`finishMatch(fighters[0], 'x')`);
  assert.equal(rich.el('btnEndGoal').textContent, 'You can unlock Gold Aura Trim → Locker');
  const all = fight(load({ save: { flair: ['trim_gold', 'trim_cyan', 'trim_crimson', 'trim_violet', 'trim_emerald', 'ko_ring', 'title_night', 'parry_cyan'] } }));
  all.run(`finishMatch(fighters[0], 'x')`);
  assert(all.el('btnEndGoal').classList.contains('hidden'));
});

// ------------------------------------------------------------------ saved data
const DAMAGED = {
  numbers: { name: 42, coins: 'NaN', crowns: null, streak: 'abc', storyChapter: 2.5, arena: 'moon', crownHolder: { a: 1 }, muted: 'yes' },
  lists: { missions: { wins: { progress: 'x', goal: null, reward: '<b>1</b>', claimed: 'no' }, kos: 7 }, flair: 'all', leaderboard: { a: 1 }, unlocked: 5 },
  records: { career: 'none', arenaWins: [1, 'x'], rivalry: { Omar: { w: 'a', l: -3, last: 'me' } }, batStyle: { ears: '<', emblem: 3, trim: 'url(x)' } },
  huge: { coins: 1e300, crowns: -5, streak: Infinity, missions: { wins: { progress: 1e99, goal: -1, reward: 1e9, claimed: 1 } } }
};
for (const [name, save] of Object.entries(DAMAGED)) test(`saved data: a damaged save (${name}) still opens a clean game`, () => {
  const g = load({ save });
  const p = json(g, 'profile');
  for (const key of ['coins', 'crowns', 'streak', 'storyChapter']) assert(Number.isSafeInteger(p[key]) && p[key] >= 0, `${key} = ${p[key]}`);
  for (const [key, m] of Object.entries(p.missions)) {
    assert(Number.isSafeInteger(m.progress) && m.progress >= 0, `${key} progress = ${m.progress}`);
    assert.deepEqual([m.goal, m.reward, typeof m.claimed], [key === 'wins' ? 1 : 3, key === 'wins' ? 90 : 60, 'boolean'], 'goal and reward belong to the game, not to the save');
  }
  assert.equal(typeof p.name, 'string'); assert.equal(typeof p.crownHolder, 'string'); assert.equal(typeof p.muted, 'boolean');
  for (const v of [...Object.values(p.arenaWins), ...Object.values(p.career), ...Object.values(p.rivalry).flatMap(r => [r.w, r.l])]) assert(Number.isSafeInteger(v) && v >= 0, JSON.stringify(p));
  assert.match(p.batStyle.trim, HEX);
  fight(g).run(`finishMatch(fighters[0], 'x'); renderMissions(); goToLobby(); startMatch(1); draw(1)`);
  assert.doesNotMatch(g.el('missionsList').innerHTML + g.el('endRewardBanner').textContent, /NaN|undefined|<b>1/);
});
test('saved data: a malformed object in a numeric field cannot prevent startup', () => {
  let g;
  assert.doesNotThrow(() => { g = load({ save: { coins: 345, storyChapter: { toString: 0 } } }); });
  assert.equal(g.run('profile.coins'), 345);
  assert.equal(g.run('profile.storyChapter'), 1);
});
test('saved data: a good save is kept as it is', () => {
  const save = { name: 'Mido', coins: 345, crowns: 6, streak: 4, storyChapter: 3, storyCleared: false, difficulty: 'hard', equipped: 'batgirl', arena: 'storm_spire', crownHolder: 'Omar', muted: true, musicEnabled: false, flair: ['trim_gold'], batStyle: { ears: 'arkham', emblem: 'oval', trim: '#facc15' },
    career: { totalParries: 7, totalRevenges: 2, maxCombo: 9 }, arenaWins: { gotham_tower: 1, neon_helipad: 2, storm_spire: 3 }, rivalry: { Omar: { w: 2, l: 1, last: 'bot' } } };
  const p = json(load({ save }), 'profile');
  for (const key of Object.keys(save)) if (key !== 'streak') assert.deepEqual(p[key], save[key], key);
});
test('saved data: a story chapter or an online match never saves its borrowed rooftop', () => {
  const g = load({ save: { arena: 'neon_helipad' } });
  g.run(`launchStoryChapter(3)`); g.wait(1600);
  assert.equal(g.run('getActiveArena().id'), 'storm_spire');
  g.run('saveProfile()');
  assert.equal(g.saved().arena, 'neon_helipad', 'story');
  g.run('goToLobby()');
  assert.equal(g.run('getActiveArena().id'), 'neon_helipad');
  online(g).run('saveProfile()');
  assert.equal(g.run('getActiveArena().id'), 'storm_spire');
  assert.equal(g.saved().arena, 'neon_helipad', 'online');
  g.run('goToLobby()');
  assert.equal(g.run('getActiveArena().id'), 'neon_helipad');
});
test('saved data: a batarang you send back counts in your record', () => {
  const g = fight(load());
  g.run(`{ const [p, b] = fighters; p.x = 400; b.x = 520; p.invulnTimer = 0; p.parryTimer = 0.3; projectiles = [{ id: 1, ownerId: b.id, x: 410, y: p.y - 32, vx: -300, vy: 0, dir: -1, age: 0, angle: 0, life: 1, returning: false, deflected: false, color: '#fff', hitIds: [] }]; }`);
  g.steps(2);
  assert.deepEqual(json(g, '[playerStats.parries, profile.career.totalParries]'), [1, 1]);
});

// ------------------------------------------------------------------ security register
test('security: at most 12 colours are kept for a suit, the oldest goes first', () => {
  const g = load();
  assert.equal(g.run(`for (let i = 0; i < 50; i++) getSuitLayers(COSTUMES[0], '#0000' + (10 + i)); suitLayers.get(COSTUMES[0]).size`), 12);
  assert.deepEqual(json(g, `(() => { for (let i = 0; i < 50; i++) { getFloorPicture('#0000' + (10 + i), true); getFloorPicture('#0000' + (10 + i), false); } return [floorPictures.player.size, floorPictures.rival.size]; })()`), [12, 12]);
  assert.deepEqual(json(g, `[...suitLayers.get(COSTUMES[0]).keys()].filter(k => k === '#000010' || k === '#000059')`), ['#000059']);
});
test('security: only a real colour can be a trim', () => {
  const g = load();
  const trim = v => g.run(`createFighter({ id: 'z', name: 'Z', costume: COSTUMES[0], batStyle: { ears: 'classic', emblem: 'wing', trim: ${JSON.stringify(v)} }, x: 1 }).batTrim`);
  for (const bad of ['red', '#fff', 'url(#a)', '#12345g', '#1234567', { a: 1 }, 7]) assert.equal(trim(bad), '', JSON.stringify(bad));
  assert.equal(trim('#Ff00aa'), '#Ff00aa');
});
test('security: the diagnostics handle is only there on this computer or with ?debug=1', () => {
  const seen = url => typeof load({ url }).window.__BATMAN_ENGINE__;
  assert.deepEqual(['https://game.example/', 'https://game.example/?room=ABCD', 'http://localhost/', 'http://127.0.0.1:8200/', 'https://game.example/?debug=1'].map(seen), ['undefined', 'undefined', 'object', 'object', 'object']);
});
test('security: one swing or one batarang hits a rival once', () => {
  const g = fight(load());
  g.run(`{ const [p, b] = fighters; p.x = 400; b.x = 430; p.facing = 1; b.invulnTimer = 0; startAttack(p); p.attackWindup = 0; p.attackTimer = 0.16; }`);
  const hit = () => g.run(`{ const [p, b] = fighters; b.invulnTimer = 0; applyHit(p, b, 11, 210, false, { isMelee: true, hitIds: p.strikeHits }); } fighters[1].damage`);
  assert.equal(hit(), 11);
  assert.equal(hit(), 11, 'the same swing again');
  g.run(`fighters[0].attackTimer = fighters[0].attackCooldown = fighters[0].stunTimer = 0; startAttack(fighters[0])`);
  assert(hit() > 11, 'the next swing counts');
  // A replayed input message is dropped by its number.
  const h = online(load());
  h.run(`openOnlineSocket('TEST'); onlineRole = 'host'; onlineMode = true;`);
  const say = seq => h.run(`onlineWs.onmessage({ data: JSON.stringify({ type: 'input', pid: 'p2', seq: ${seq}, p: 1 }) }); const left = remoteInputs.p2.buffer.punch; remoteInputs.p2.buffer.punch = 0; left > 0`);
  assert.deepEqual([say(1), say(1), say(2), say(1)], [true, false, true, false]);
});

// ------------------------------------------------------------------ controls
test('controls: one rule decides about Pause for the button, Esc and a lost focus', () => {
  const ways = { button: g => g.el('btnPause').click(), esc: g => g.key('keydown', 'Escape'), blur: g => g.window.fire('blur'), hide: g => { g.document.hidden = true; g.document.fire('visibilitychange'); } };
  for (const [name, pause] of Object.entries(ways)) {
    const alone = fight(load());
    assert.equal(alone.run('canPause()'), true);
    pause(alone);
    assert.equal(alone.run('gameState'), 'paused', name);
    assert.equal(alone.run('canPause()'), false);
    const room = online(load());
    assert.equal(room.run('canPause()'), false);
    pause(room);
    assert.equal(room.run('gameState'), 'playing', `${name} must not stop an online match`);
  }
});
test('controls: a pause during the countdown neither skips nor repeats a number', () => {
  const g = load();
  g.run(`updateAI = () => {}; window.__beeps = []; { const old = showBanner; showBanner = (t, ...a) => { window.__beeps.push(t); old(t, ...a); }; } startMatch(1)`);
  for (let i = 0; i < 130; i++) { g.steps(1); if (i % 7 === 3) g.run('pauseGame(); resumeGame()'); }
  assert.deepEqual(json(g, 'window.__beeps').slice(0, 3), ['3', '2', '1']);
  assert.equal(json(g, 'window.__beeps').length, 4);
});
test('controls: the keys of the fight never open a browser shortcut', () => {
  const g = fight(load());
  for (const code of ['KeyD', 'KeyS', 'KeyA', 'KeyW', 'KeyE', 'KeyJ', 'KeyK', 'KeyL', 'KeyC', 'KeyV', 'KeyX', 'KeyZ', 'KeyQ', 'KeyF', 'Enter', 'Space', 'ArrowLeft']) {
    assert(g.key('keydown', code, { ctrlKey: true }).defaultPrevented, `Ctrl is Block, so Ctrl+${code} is a normal thing to press`);
  }
  for (const code of ['KeyR', 'F5', 'Tab']) assert(!g.key('keydown', code, { ctrlKey: true }).defaultPrevented, `${code} is not a fight key`);
  assert(!g.key('keydown', 'KeyC', { metaKey: true }).defaultPrevented, 'the Command key belongs to the browser');
  g.run('goToLobby()');
  assert(!g.key('keydown', 'KeyS', { ctrlKey: true }).defaultPrevented, 'the lobby leaves shortcuts alone');
});
test('controls: a finger that the phone takes away lets go of the stick and the pad', () => {
  for (const [mode, zone] of [['analog', 'analogZone'], ['dpad', 'dpadZone']]) {
    const g = fight(load({ touch: true, save: { touchMode: mode } }));
    const el = g.el(zone);
    el.fire('pointerdown', { pointerId: 7, clientX: 200, clientY: 200 });
    el.fire('pointermove', { pointerId: 7, clientX: 390, clientY: 200 });
    assert.equal(g.run('keys.right'), true, mode);
    el.fire('pointercancel', { pointerId: 9 });
    assert.equal(g.run('keys.right'), true, 'another finger changes nothing');
    el.fire('pointercancel', { pointerId: 7 });
    assert.deepEqual(json(g, '[keys.left, keys.right, keys.down]'), [false, false, false], mode);
    el.fire('pointerdown', { pointerId: 8, clientX: 200, clientY: 200 });
    el.fire('pointermove', { pointerId: 8, clientX: 10, clientY: 200 });
    assert.equal(g.run('keys.left'), true, 'the next finger works');
    g.window.fire('blur');
    assert.equal(g.run('keys.left'), false);
  }
});

// ------------------------------------------------------------------ online
test('online: a guest who comes back to the tab starts from fresh pictures', () => {
  const g = online(load(), 'guest');
  g.run(`guestSnaps.push({ t: 1, fighters: [] }); guestPlayT = 5; guestClockOffset = 9; guestClockSamples.push(1, 2); keys.right = true;`);
  g.document.hidden = true; g.document.fire('visibilitychange');
  g.run('keys.right = true'); g.wait(5000);
  g.document.hidden = false; g.document.fire('visibilitychange');
  assert.deepEqual(json(g, '[guestSnaps.length, guestPlayT, guestClockOffset, guestClockSamples.length, keys.right, performance.now() - guestWatchStartedAt]'), [0, null, null, 0, false, 0]);
  const h = online(load());
  h.run('guestSnaps.push({ t: 1, fighters: [] })'); h.document.fire('visibilitychange');
  assert.equal(h.run('guestSnaps.length'), 1, 'the host has nothing to reset');
});
test('online: a match that starts puts story things away', () => {
  const g = load({ save: { arena: 'neon_helipad' } });
  g.run('launchStoryChapter(1)');
  g.el('storyModal').classList.remove('hidden');
  online(g);
  g.wait(3000);
  assert.deepEqual(json(g, '[storyActive, lastWasStory, onlineMode, fighters.map(f => f.id).join()]'), [false, false, true, 'p1,p2']);
  assert(g.el('storyModal').classList.contains('hidden') && g.el('storyClashOverlay').classList.contains('hidden'));
  g.run(`finishMatch(fighters[0], 'x')`);
  assert.equal(g.run('profile.storyChapter'), 1, 'an online win is not a story win');
  g.run('goToLobby(true)');
  assert.equal(g.run('profile.arena'), 'neon_helipad');
});
test('online: a match against the computer does not cost you your seat in the room', () => {
  for (const button of ['btnPlayAgain', 'btnEndToLobby', 'btnPauseExit']) {
    const g = load();
    g.run(`onlineRole = 'guest'; onlineSelfPid = 'p2'; onlineRoomCode = 'TEST'; onlineWs = new WebSocket('ws://x'); window.__ws = onlineWs; onlinePlayers = [{ pid: 'p1' }, { pid: 'p2' }];`);
    fight(g);
    if (button === 'btnPauseExit') g.run('pauseGame()'); else g.run(`finishMatch(fighters[0], 'x')`);
    g.el(button).click();
    assert.deepEqual(json(g, '[onlineRoomCode, onlineWs === window.__ws, window.__ws.readyState]'), ['TEST', true, 1], button);
  }
});
test('online: one function plays the effects, for the socket and for the ONVO bridge', () => {
  const g = online(load(), 'guest');
  for (const fx of ['hit', 'parry', 'ko', 'surge', 'ledge']) {
    g.run('particleCount = 0; popups = []; shakeMag = 0');
    g.run(`handleOnlineFx({ type: 'event', kind: 'fx', fx: '${fx}', x: 1e9, y: 'a', color: 'javascript:', label: 'x'.repeat(99), heavy: 1 })`);
    assert(g.run('particleCount') > 0 && g.run('popups.length') > 0, fx);
    assert(g.run('popups.every(p => p.text.length <= 24 && Math.abs(p.x) <= WORLD_W + 200)'), `${fx} must be cut to size`);
  }
  g.run(`particleCount = 0; onlineRole = 'host'; handleOnlineFx({ fx: 'hit' })`);
  assert.equal(g.run('particleCount'), 0, 'the host has its own effects');
  g.run(`onlineRole = 'guest'; openOnlineSocket('TEST'); onlineMode = true; onlineWs.onmessage({ data: JSON.stringify({ type: 'event', kind: 'fx', fx: 'ko', x: 5, y: 5 }) })`);
  assert(g.run('particleCount') > 0, 'the socket uses it');
});
test('online: every screen gives a match the same name', () => {
  const names = seats => { const g = online(load(), 'host', seats); const hud = g.el('hudModeLabel').textContent; g.run(`finishMatch(fighters[0], 'x')`); return [hud, g.el('endBadge').textContent, g.run('profile.leaderboard[0].mode')]; };
  assert.deepEqual(names(2), Array(3).fill('Online · 2 players'));
  assert.deepEqual(names(4), Array(3).fill('Online · 4 players'));
  const g = online(load());
  assert.match(fs.readFileSync(file, 'utf8'), /id="onlineLevelChip"[^>]*aria-disabled="true"[^>]*>Online = Knight</, 'the fixed level is shown, not silently applied');
});

// ------------------------------------------------------------------ tips and ONVO
test('tips: they wait for a match against the computer and leave with it', () => {
  const g = load(), hidden = () => g.el('coach').classList.contains('hidden');
  online(g); g.wait(400);
  assert(hidden(), 'no tips in an online match');
  g.run('goToLobby()'); fight(g); g.wait(400);
  assert(!hidden(), 'the first tip shows');
  g.run('pauseGame()'); g.wait(200); assert(hidden(), 'paused');
  g.run('resumeGame()'); g.wait(200); assert(!hidden(), 'back in the fight');
  g.run('goToLobby()'); g.wait(200); assert(hidden(), 'gone with the match');
});
test('ONVO: solo players get the platform room, and never the raw address', () => {
  const calls = [];
  const g = load({ url: 'https://edge.example/index.html', onvo: { snapshot: { connection: 'solo' }, openRoom: () => calls.push('openRoom') } });
  g.window.open = to => calls.push(to);
  g.el('btnOnlineOpen').click();
  assert.deepEqual(calls, ['openRoom']);
  assert(g.el('onlineModal').classList.contains('hidden'), 'the room-code window must not open');
  g.window.self = {}; // in a frame
  g.document.fullscreenEnabled = false;
  g.el('btnFullscreen').click();
  assert.deepEqual(calls, ['openRoom'], 'no new tab with the raw address');
  assert.doesNotMatch(String(g.el('manualField').value) + g.el('manualLink').href, /edge\.example/);
  g.window.__onvoGame.snapshot.connection = 'joined';
  g.el('btnOnlineOpen').click();
  assert(!g.el('onlineModal').classList.contains('hidden'), 'in a room the roster opens');
});
test('ONVO: in a platform room our own code, invite and ping stay out of the way', () => {
  const g = online(load());
  g.run('onlineWs.__isOnvoBridge = true; renderOnlineRoster()');
  assert(g.el('onlineSheet').classList.contains('onvo-room'));
  g.run(`startOnlineMatch('storm_spire', onlinePlayers)`);
  assert(g.el('hudPingPill').classList.contains('hidden'));
  g.run('closeOnlineRoom(true)');
  assert(!g.el('onlineSheet').classList.contains('onvo-room'));
});

// ------------------------------------------------------------------ picture quality
test('quality: a slow phone loses rain first and is resized at most once in a match', () => {
  const g = fight(load({ touch: true }));
  g.window.devicePixelRatio = 3;
  g.run(`dprCap = maxDprCap; resizeCanvas(); window.__sizes = [dpr]; { const old = resizeCanvas; resizeCanvas = () => { old(); window.__sizes.push(dpr); }; } rawP95Ms = 40`);
  const slow = seconds => g.run(`for (let i = 0; i < ${seconds * 60}; i++) adaptResolution(1 / 60); [perfLowMode, window.__sizes.length - 1].join()`);
  assert.equal(slow(2.1), 'true,0', 'rain and sparks go first, the picture stays');
  assert.equal(slow(3), 'true,1', 'still slow: one step down');
  assert.equal(slow(60), 'true,1', 'and never a second one in the same match');
  g.run('startMatch(1)');
  assert.equal(slow(60), 'true,2', 'the next match may take one more');
});
test('quality: name plates of two fighters on one spot do not print over each other', () => {
  const g = fight(load(), 1);
  g.run(`fighters[1].x = fighters[2].x = 500; fighters[1].prevX = fighters[2].prevX = 500; window.__at = []; { const old = ctx.drawImage; ctx.drawImage = (img, x, y) => { if (img.__labelMeta) window.__at.push([img.__labelMeta.text, y]); }; } draw(1)`);
  const at = Object.fromEntries(json(g, 'window.__at'));
  const [a, b] = json(g, 'fighters.slice(1, 3).map(f => f.name)');
  assert(Math.abs(at[a] - at[b]) >= 12, `${a} at ${at[a]}, ${b} at ${at[b]}`);
});
test('quality: unequal-width name plates use interpolated positions and fresh bounds', () => {
  const g = fight(load(), 2);
  g.run("fighters[0].name = 'MMMMMMMMMMMMMMMM'; fighters[1].name = 'X'; fighters[0].x = 400; fighters[1].x = 430; fighters[0].prevX = 400; fighters[1].prevX = 430; fighters[0].y = fighters[1].y = ARENA_Y; fighters[0].scale = fighters[1].scale = 1; draw(1)");
  const labels = json(g, 'fighters.map(f => ({ x: f.plateX, halfW: f.plateHalfW, top: f.plateY - f.plateBaselineY, bottom: f.plateY - f.plateBaselineY + f.plateHeight }))');
  const [a, b] = labels;
  assert(Math.abs(a.x - b.x) < a.halfW + b.halfW, 'fixture requires horizontal overlap');
  assert(a.bottom <= b.top || b.bottom <= a.top, 'unequal-width labels must be stacked without intersection');
});
test('quality: a rival keeps the coloured ring on the floor in every part of the roof', () => {
  const g = fight(load());
  const rings = x => g.run(`{ const b = fighters[1]; b.x = b.prevX = ${x}; b.grounded = true; b.batTrim = '#12ab34'; window.__n = 0; const old = ctx.drawImage; ctx.drawImage = img => { if (img === floorPictures.rival.get('#12ab34')) window.__n++; }; drawFighter(b, 1, 1, 1); ctx.drawImage = old; } window.__n`);
  assert.deepEqual([150, 480, 850].map(rings), [1, 1, 1]);
  const painted = json(g, `(() => { const all = [], brush = new Proxy({ globalAlpha: 1 }, { get: (t, k) => k in t ? t[k] : (...a) => { if (k === 'ellipse') all.push([t.fillStyle, a[1]]); } }); paintFloorMarks(brush, '#12ab34', false); return all; })()`);
  assert.deepEqual(painted, [['rgba(2, 6, 23, 0.55)', 0], ['#12ab34', 5]], 'the shadow, and the ring in the colour of the rival');
});

// ------------------------------------------------------------------ sound and shop
// A sound card that only keeps time, and recordings that only know whether they play.
function withSound(g) {
  const card = new Proxy(function () {}, {
    get: (_, key) => key === 'currentTime' ? g.run('performance.now()') / 1000 : key === 'state' ? 'running' : key === 'sampleRate' ? 8 : key === 'getChannelData' ? () => [] : card,
    set: () => true, apply: () => card
  });
  const tracks = [];
  g.window.AudioContext = function () { return card; };
  g.window.Audio = class {
    constructor(src) { this.src = src; this.paused = true; this.volume = 1; tracks.push(this); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    addEventListener() {}
  };
  g.playing = () => tracks.filter(t => !t.paused && t.volume > 0).map(t => t.src.replace(/^.*\/|\.mp3$/g, ''));
  g.run('ensureAudio()');
  g.wait(3000);
  return g;
}
test('sound: the fight has its own music, and the menu music returns afterwards', () => {
  const g = withSound(load());
  assert.deepEqual(g.playing(), ['gotham_battle_cc0']);
  fight(g, 1);
  g.wait(3000);
  assert.deepEqual(g.playing(), ['gotham_tension_cc0'], 'only the fight track, faded in');
  g.run('pauseGame()');
  g.wait(3000);
  assert.deepEqual(g.playing(), ['gotham_tension_cc0'], 'a pause keeps the track');
  g.run('goToLobby()');
  g.wait(3000);
  assert.deepEqual(g.playing(), ['gotham_battle_cc0']);
});
test('sound: music comes back after every way of silencing it', () => {
  const g = withSound(load());
  const hide = hidden => { g.document.hidden = hidden; g.document.fire('visibilitychange'); };
  for (const [name, off, on] of [['sound', () => g.run('toggleMute()'), () => g.run('toggleMute()')], ['music', () => g.run('toggleMusic()'), () => g.run('toggleMusic()')], ['tab', () => hide(true), () => hide(false)]]) {
    off(); g.wait(1500);
    assert.deepEqual(g.playing(), [], name + ' off is silent');
    on(); g.wait(1500);
    assert.deepEqual(g.playing(), ['gotham_battle_cc0'], name + ' on again plays');
  }
});
test('sound: a recording that cannot load does not silence the other one', () => {
  const g = withSound(load());
  g.run('localBgmFightFailed = true');
  fight(g, 1);
  g.wait(3000);
  assert.deepEqual(g.playing(), ['gotham_battle_cc0']);
});
test('shop: the Neon Parry Ring you paid for colours your shield, and only yours', () => {
  const g = fight(load());
  const shield = (who, flair) => json(g, `(() => { profile.flair = ${JSON.stringify(flair)}; const f = fighters[${who}]; f.parryTimer = 0.2; f.x = f.prevX = 500;
    const seen = [], old = ctx.arc; ctx.arc = (x, y, r) => { if (r === 30) seen.push(ctx.strokeStyle); }; drawFighter(f, 0, 1, 1); ctx.arc = old; f.parryTimer = 0; return seen; })()`);
  const plain = shield(0, []);
  assert.equal(plain.length, 2);
  assert.notDeepEqual(shield(0, ['parry_cyan']), plain, 'bought: another colour');
  assert.deepEqual(shield(1, ['parry_cyan']), plain, 'rivals keep the gold one');
});

// ------------------------------------------------------------------ suits
const STATES = [{}, { vx: 300 }, { vx: -300, dashTimer: 0.1 }, { attackTimer: 0.1 }, { attackTimer: 0.05, isAirAttack: true, grounded: false, vy: -300 }, { parryTimer: 0.2 }, { stunTimer: 0.2 }, { flashWhite: 0.1 }, { surgeTimer: 1 }, { attackWindup: 0.05 }];
const NINE = `fighters = COSTUMES.map((c, i) => createFighter({ id: 'f' + i, name: 'F' + i, isPlayer: i === 0, costume: c, x: 100 + i * 90, facing: i % 2 ? 1 : -1, stocks: 2 }));`;
test('suits: a fight creates no gradient, no path and no picture while it is drawn', () => {
  const g = fight(load());
  const frames = n => g.run(`for (let i = 0; i < ${n}; i++) { const state = ${JSON.stringify(STATES)}[i % ${STATES.length}]; for (const f of fighters) drawFighter(Object.assign(f, { vx: 0, vy: 0, grounded: true, dashTimer: 0, attackTimer: 0, attackWindup: 0, isAirAttack: false, parryTimer: 0, stunTimer: 0, flashWhite: 0, surgeTimer: 0, invulnTimer: 0 }, state), i * 17, 1, 1); }`);
  g.run(`${NINE} document.__made = 0; { const old = document.createElement; document.createElement = tag => { if (tag === 'canvas') document.__made++; return old(tag); }; }`);
  frames(STATES.length); // the first round paints and keeps the two pictures of each suit
  const count = () => [g.calls.createLinearGradient, g.calls.createRadialGradient, g.calls.createConicGradient, g.calls.Path2D, g.window.document.__made].map(n => n || 0);
  const before = count(), lines = g.calls.lineTo;
  frames(200);
  assert(g.calls.lineTo > lines + 10000, 'the suits must really be drawn');
  assert.deepEqual(count(), before);
});
test('suits: a fighter is drawn with few shapes, so four of them stay cheap on a phone', () => {
  const g = fight(load());
  const shapes = json(g, `(() => { ${NINE} const out = {}; for (const f of fighters) for (const vx of [0, 300]) { f.invulnTimer = 0; f.vx = vx; f.grounded = true; drawFighter(f, 0, 1, 1); let n = 0; const { fill, stroke } = ctx; ctx.fill = ctx.stroke = () => { n++; }; drawFighter(f, 0, 1, 1); ctx.fill = fill; ctx.stroke = stroke; out[f.costume.id] = Math.max(out[f.costume.id] || 0, n); } return out; })()`);
  assert.equal(Object.keys(shapes).length, 9);
  // On 2026-12-28 it was 20 to 22 for a caped suit and 52 for Catwoman.
  for (const [id, n] of Object.entries(shapes)) assert(n > 5 && n <= 24, `${id}: ${n} shapes`);
});
test('suits: they are drawn exactly as large as the fighter that takes the hits', () => {
  const g = fight(load());
  const sizes = json(g, `(() => { ${NINE} const out = []; for (const size of [1, 1.35]) for (const f of fighters) { f.scale = size; f.sx = f.sy = 1; const all = [], old = ctx.scale; ctx.scale = (x, y) => all.push(Math.abs(x), y); drawFighter(f, 0, 1, 1); ctx.scale = old; out.push(all[0], all[1]); } return out; })()`);
  assert.deepEqual(sizes, [...Array(18).fill(1), ...Array(18).fill(1.35)]);
});
test('suits: a made-up style name from another player draws the plain suit', () => {
  const g = fight(load());
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', '']) {
    g.run(`fighters[1].hasCustomStyle = true; fighters[1].costume = COSTUMES[0]; fighters[1].batEars = fighters[1].batEmblem = ${JSON.stringify(name)}; drawFighter(fighters[1], 0, 1, 1)`);
  }
});
test('suits: the lobby hero is drawn fresh, fighters in a match use the stored pictures', () => {
  const g = load();
  const stored = code => g.run(`{ const old = ctx.drawImage; window.__n = 0; ctx.drawImage = img => { if (img.width === 144) window.__n++; }; ${code}; ctx.drawImage = old; } window.__n`);
  assert.equal(stored('draw(1)'), 0, 'stored pictures are three times fighter size, the lobby shows more than six');
  assert.equal(g.run("profile.equipped = 'catwoman'; draw(1); [lobbyHero.costume.id, roseLayers === null].join()"), 'catwoman,true', 'Catwoman too');
  fight(g);
  assert(stored('fighters.forEach(f => { f.costume = COSTUMES[1]; f.invulnTimer = 0; f.vx = 300; }); draw(1)') >= 4);
});

// ------------------------------------------------------------------ room server
function room() {
  const src = fs.readFileSync(workerFile, 'utf8').replaceAll('\r', '');
  const clock = { now: 1e6 };
  const Room = vm.runInNewContext(src.slice(src.indexOf('function sanitizeRoomCode'), src.indexOf('export default')).replace('export class BrawlRoom', 'class BrawlRoom') + '\nBrawlRoom',
    { DurableObject: class {}, Date: { now: () => clock.now } });
  const sockets = [];
  const wake = () => Object.assign(new Room(), { ctx: { getWebSockets: () => sockets } }); // a new object is what waking from sleep looks like
  const seat = (pid, sid) => {
    let meta = { pid, role: pid === 'p1' ? 'host' : 'guest', code: 'TEST', sid, inMatch: false, lastSeenAt: clock.now };
    const s = { sent: [], writes: 0, deserializeAttachment: () => structuredClone(meta), serializeAttachment: m => { meta = structuredClone(m); s.writes++; }, send: raw => s.sent.push(JSON.parse(raw)), close: () => { s.closed = true; }, get meta() { return meta; } };
    sockets.push(s);
    return s;
  };
  return { clock, wake, seat };
}
test('room server: a dead phone loses its seat after 30 s, also when the room slept in between', async () => {
  const { clock, wake, seat } = room();
  const host = seat('p1', 'hosthost1'), dead = seat('p2', 'guestguest');
  let live = wake();
  await live.webSocketMessage(host, '{"type":"ping","t":1}');
  for (let i = 0; i < 5; i++) { clock.now += 9000; live = wake(); await live.webSocketMessage(host, '{"type":"ping","t":1}'); }
  assert(dead.closed, 'every wake used to give the dead phone another 30 seconds');
  assert(!host.closed, 'the phone that still talks keeps its seat');
});
test('room server: a recent message must survive a wake and expire only after the conservative deadline', async () => {
  const { clock, wake, seat } = room();
  const host = seat('p1', 'hosthost1'), guest = seat('p2', 'guestguest');
  let live = wake();
  clock.now += 9000;
  await live.webSocketMessage(guest, '{"type":"ping","t":1}');
  live = wake();
  clock.now += 22000;
  await live.webSocketMessage(host, '{"type":"ping","t":2}');
  assert(!guest.closed, 'only 22 seconds of real inactivity have passed');
  clock.now += 10000;
  await live.webSocketMessage(host, '{"type":"ping","t":3}');
  assert(guest.closed, 'a dead socket may not remain forever after waking');
  assert(!host.closed);
});
test('room server: the time of the last message is written at most every 10 s', async () => {
  const { clock, wake, seat } = room();
  const host = seat('p1', 'hosthost1'), live = wake();
  for (let i = 0; i < 300; i++) { clock.now += 100; await live.webSocketMessage(host, '{"type":"ping","t":1}'); }
  assert(host.writes >= 2 && host.writes <= 3, `${host.writes} writes in 30 s`);
  assert(clock.now - host.meta.lastSeenAt <= 10000);
});
test('room server: only a real colour can be a trim', async () => {
  const { wake, seat } = room();
  const host = seat('p1', 'hosthost1'), live = wake();
  const trim = async v => { await live.webSocketMessage(host, JSON.stringify({ type: 'join', name: 'A', suit: 'cyber', batStyle: { ears: 'classic', emblem: 'wing', trim: v } })); return host.meta.batStyle.trim; };
  for (const bad of ['red', '#fff', 'url(x)', '#12345g', '#1234567', { a: 1 }]) assert.equal(await trim(bad), '', JSON.stringify(bad));
  assert.equal(await trim('#38bdf8'), '#38bdf8');
});

(async () => {
  const failed = [];
  for (const [name, fn] of tests.filter(([n]) => n.startsWith(only))) {
    try { await fn(); console.log(`PASS ${name}`); } catch (error) { failed.push(error); console.log(`FAIL ${name}: ${String(error.message).split('\n').slice(0, 6).join(' ')}`); }
  }
  if (failed.length) throw failed[0];
})().catch(error => { console.error(error); process.exitCode = 1; });
