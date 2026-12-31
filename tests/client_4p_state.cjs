'use strict';

/**
 * Client-side 2-4P online invariants, executed against the ACTUAL functions in
 * index.html inside a minimal VM sandbox (no toy re-implementations).
 *
 * Covers:
 *  - startOnlineMatch roster ids, single isPlayer, inward facing, spawn spacing
 *  - independent per-pid remoteInputs queues with identical guest seq numbers
 *  - per-pid ackByPid pruning of only that guest's own input history
 *  - ackByPid snapshot emission for 4 seats
 *  - Sudden Death tie-break for 3-4 tied leaders (and no false trigger)
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r/g, '');

function extractFunctionBlock(src, signature) {
  const start = src.indexOf(signature);
  if (start === -1) throw new Error(`Missing function signature in source: ${signature}`);
  const braceStart = src.indexOf('{', start);
  if (braceStart === -1) throw new Error(`Malformed function block: ${signature}`);
  let depth = 0;
  let inStr = null;
  let escaped = false;
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated function block: ${signature}`);
}

function sliceBlock(startMarker, endMarker) {
  const a = html.indexOf(startMarker);
  const b = html.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, `Missing slice ${startMarker}`);
  return html.slice(a, b);
}

const noop = () => {};
const makeEl = () => ({
  textContent: '',
  innerHTML: '',
  className: '',
  hidden: false,
  style: {},
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  appendChild: noop,
  addEventListener: noop
});

function makeClientContext() {
  const elements = new Map();
  const state = {
    COSTUMES: [
      { id: 'vigilante', name: 'Vigilante', accent: '#38bdf8', speedMult: 1 },
      { id: 'catwoman', name: 'Catwoman', accent: '#f472b6', speedMult: 1.05 }
    ],
    WORLD_W: 960,
    ARENA_Y: 420,
    profile: { arena: 'gotham_tower', name: 'Tester', batStyle: null },
    onlineMode: false,
    onlineRole: 'host',
    onlineSelfPid: 'p1',
    onlineRoomCode: 'ROOM',
    onlinePlayers: [],
    onlineGuestDisconnected: false,
    pickedArena: null,
    guestSnaps: [], guestPosHistory: [], guestClockSamples: [],
    ARENA_IDS: ['gotham_tower', 'neon_helipad', 'storm_spire'],
    storyActive: false,
    storyClashTimer: null,
    clearTimeout: noop,
    onlinePingTimer: null,
    onlineWs: null,
    selectedMode: 'idle',
    gameState: 'lobby',
    matchTime: 60,
    arenaLeft: 110,
    arenaRight: 850,
    suddenDeath: false,
    fighters: [],
    projectiles: [],
    crates: [],
    skipNextRawFrameSample: false,
    guestTargetState: null,
    lastGuestSnapAt: 0,
    guestSnapDirty: false,
    guestInputSeq: 0,
    lastGuestAckSeq: 0,
    guestAckSeq: 0,
    guestInputHistory: [],
    remoteKeys: { left: false, right: false, down: false },
    remoteBuffer: { jump: 0, cut: 0, punch: 0, parry: 0, dash: 0, batarang: 0, surge: 0 },
    remoteInputs: {},
    onlineRematchVotes: new Set(),
    lastSentInputSig: '',
    lastNetInputAt: 0,
    lastNetSnapshotAt: 0,
    totalFixedTicks: 60,
    noteGuestSnapshot: noop,
    btnPause: makeEl(),
    hudModeLabel: makeEl(),
    hudRoundLabel: makeEl(),
    playerNameInput: { value: 'Tester' },
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, makeEl());
        return elements.get(id);
      }
    },
    performance: { now: () => 1000 },
    rebuildArenaVisuals: noop,
    saveProfile: noop,
    getDefaultSuitName: () => 'Vigilante',
    getEquippedCostume: () => state.COSTUMES[0],
    updateHudPills: noop,
    setInterval() { return 77; },
    clearInterval: noop,
    showMobileToast: noop,
    goToLobby: noop,
    showBanner: noop,
    finishMatch: noop,
    renderOnlineRoster: noop,
    closeOnlineRoom: noop,
    matchStartedWith: null,
    startMatch(stage) {
      state.matchStartedWith = stage;
      state.fighters = [];
      state.gameState = 'playing';
    }
  };
  const ctx = vm.createContext(state);
  vm.runInContext([
    extractFunctionBlock(html, 'function applyGuestAckFromSnapshot('),
    extractFunctionBlock(html, 'function ensureRemoteInput('),
    extractFunctionBlock(html, 'function resetOnlineRound('),
    extractFunctionBlock(html, 'function clearGuestPlayback('),
    extractFunctionBlock(html, 'function isOnvoRoom('),
    extractFunctionBlock(html, 'function createFighter('),
    extractFunctionBlock(html, 'function matchLabel('),
    extractFunctionBlock(html, 'function cleanTrim('),
    extractFunctionBlock(html, 'function borrowArena('),
    extractFunctionBlock(html, 'function returnArena('),
    extractFunctionBlock(html, 'function leaveStory('),
    extractFunctionBlock(html, 'function startOnlineMatch('),
    html.match(/  const POSE = \{[^}]*\};/)[0],
    extractFunctionBlock(html, 'function poseFlags('),
    extractFunctionBlock(html, 'function swingClass('),
    extractFunctionBlock(html, 'function swingFlags('),
    extractFunctionBlock(html, 'function sendOnlineHostSnapshot(')
  ].join('\n'), ctx);

  // Real ws.onmessage handler body (guest input + snapshot ack routing).
  vm.runInContext(sliceBlock('  const ROOM_MESSAGES = {', '  function openOnlineSocket('), ctx);
  vm.runInContext('var ws = {};\nvar code = "ROOM";\nonlineWs = ws;\n' + sliceBlock('    ws.onmessage = (ev) => {', '    ws.onclose = () => {'), ctx);
  return { state, ctx };
}

// ---------------------------------------------------------------------------
// 1. startOnlineMatch with 2, 3, and 4 frozen seats
// ---------------------------------------------------------------------------
{
  const { state, ctx } = makeClientContext();
  for (const n of [2, 3, 4]) {
    for (const selfPid of ['p1', `p${n}`]) {
      state.onlineSelfPid = selfPid;
      state.onlineRole = selfPid === 'p1' ? 'host' : 'guest';
      state.onlineRoomCode = 'ROOM';
      state.onlinePlayers = [{ pid: 'p9', role: 'host' }, { pid: 'p8', role: 'guest' }];
      state.pickedArena = null;
      state.btnPause = makeEl();
      state.gameState = 'lobby';
      state.remoteInputs = {
        stale: {
          keys: { left: true, right: true, down: true },
          buffer: { jump: 0, cut: 0, punch: 0, parry: 0, dash: 0, batarang: 0, surge: 0 },
          ackSeq: 99,
          disconnected: false
        }
      };

      const seats = Array.from({ length: n }, (_, i) => ({
        pid: `p${i + 1}`,
        role: i === 0 ? 'host' : 'guest',
        name: `Fighter ${i + 1}`,
        suit: i % 2 ? 'catwoman' : 'vigilante',
        batStyle: null
      }));
      ctx.startOnlineMatch('neon_helipad', seats);

      const f = state.fighters;
      assert.equal(f.length, n, `${n}P: fighter count`);
      assert.deepEqual(f.map(x => x.id), seats.map(s => s.pid), `${n}P: unique seat ids p1..p${n}`);
      assert.equal(new Set(f.map(x => x.id)).size, n, `${n}P: duplicate fighter id`);

      const players = f.filter(x => x.isPlayer === true);
      assert.equal(players.length, 1, `${n}P: exactly one isPlayer for self ${selfPid}`);
      assert.equal(players[0].id, selfPid, `${n}P: isPlayer must match onlineSelfPid`);
      assert.ok(f.every(x => typeof x.isPlayer === 'boolean'), `${n}P: isPlayer must be boolean`);

      for (const x of f) {
        const expectedFacing = x.x <= 480 ? 1 : -1;
        assert.equal(x.facing, expectedFacing, `${n}P: ${x.id} at x=${x.x} must face inward (${expectedFacing})`);
        assert.ok(x.x > 110 && x.x < 850, `${n}P: spawn x=${x.x} outside arena bounds`);
      }

      const xs = f.map(x => x.x).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) {
        assert.ok(xs[i] - xs[i - 1] >= 100, `${n}P: spawns overlap (${xs.join(',')})`);
      }

      const remotePids = Object.keys(state.remoteInputs).sort();
      const expectedRemote = seats.map(s => s.pid).filter(pid => pid !== selfPid).sort();
      assert.deepEqual(remotePids, expectedRemote, `${n}P: remoteInputs must hold only the other seats`);
      assert.equal(state.onlineGuestDisconnected, false, `${n}P: seats should be connected`);
      assert.equal(state.skipNextRawFrameSample, true, `${n}P: must skip cold transition frame`);
      assert.equal(state.gameState, 'playing', `${n}P: should enter playing state`);
      // One name everywhere, built by the real matchLabel(). It used to be 'Online 1v1' or 'Online 3P' here and other names elsewhere.
      assert.equal(state.hudModeLabel.textContent, `Online · ${n} players`);
    }
  }
  console.log('PASS startOnlineMatch 2P/3P/4P: unique p1..p4 ids, single self isPlayer, inward facing, spaced spawns');
}

// ---------------------------------------------------------------------------
// 2. Independent remoteInputs[pid] queues with identical guest seq numbers
// ---------------------------------------------------------------------------
{
  const { state, ctx } = makeClientContext();
  state.onlineSelfPid = 'p1';
  state.onlineRole = 'host';
  state.gameState = 'playing';
  state.remoteInputs = {};
  state.remoteKeys = { left: false, right: false, down: false };
  state.remoteBuffer = { jump: 0, cut: 0, punch: 0, parry: 0, dash: 0, batarang: 0, surge: 0 };
  ctx.ensureRemoteInput('p2');
  ctx.ensureRemoteInput('p3');
  ctx.ensureRemoteInput('p4');

  const send = (payload) => state.ws.onmessage({ data: JSON.stringify(payload) });

  // Two guests send the exact same seq number with different controls.
  send({ type: 'input', pid: 'p3', seq: 1, l: true, j: true });
  send({ type: 'input', pid: 'p4', seq: 1, r: true, p: true });
  const r3 = state.remoteInputs.p3;
  const r4 = state.remoteInputs.p4;
  assert.equal(r3.ackSeq, 1);
  assert.equal(r4.ackSeq, 1);
  assert.equal(r3.keys.left, true, 'p3 left must be set');
  assert.equal(r3.keys.right, false, 'p4 right must NOT leak into p3');
  assert.equal(r3.buffer.jump, 0.13);
  assert.equal(r3.buffer.punch, 0, 'p4 punch must NOT leak into p3');
  assert.equal(r4.keys.right, true, 'p4 right must be set');
  assert.equal(r4.keys.left, false, 'p3 left must NOT leak into p4');
  assert.equal(r4.buffer.punch, 0.13);
  assert.equal(r4.buffer.jump, 0, 'p3 jump must NOT leak into p4');

  // p2 legacy mirrors must stay untouched by p3/p4 traffic.
  assert.equal(state.remoteKeys.right, false);
  assert.equal(state.remoteKeys.left, false);
  assert.equal(state.remoteBuffer.punch, 0);

  // Duplicate seq is ignored per-pid and cannot overwrite that guest's state.
  send({ type: 'input', pid: 'p3', seq: 1, r: true });
  assert.equal(state.remoteInputs.p3.keys.left, true, 'duplicate p3 seq must not overwrite controls');
  assert.equal(state.remoteInputs.p3.keys.right, false);

  // p2 uses the same seq independently and still updates its own + legacy queue.
  send({ type: 'input', pid: 'p2', seq: 1, d: true, b: true });
  assert.equal(state.remoteInputs.p2.ackSeq, 1);
  assert.equal(state.remoteInputs.p2.keys.down, true);
  assert.equal(state.remoteInputs.p2.buffer.batarang, 0.13);
  assert.equal(state.remoteInputs.p3.keys.down, false, 'p2 controls must not leak into p3');
  assert.equal(state.remoteKeys.down, true);
  assert.equal(state.remoteBuffer.batarang, 0.13);
  console.log('PASS remoteInputs per-pid queues: identical seq numbers stay isolated across p2/p3/p4');
}

// ---------------------------------------------------------------------------
// 3. ackByPid[selfPid] prunes only that guest's own history
// ---------------------------------------------------------------------------
{
  const { state, ctx } = makeClientContext();
  const resetHistory = () => {
    state.guestInputHistory = [1, 2, 3, 4, 5].map(seq => ({ seq, dt: 0.016 }));
    state.guestAckSeq = 0;
  };
  const remaining = () => state.guestInputHistory.map(h => h.seq);

  state.onlineSelfPid = 'p3';
  resetHistory();
  ctx.applyGuestAckFromSnapshot({ ack: 5, ackByPid: { p2: 5, p3: 2, p4: 0 } });
  assert.equal(state.guestAckSeq, 2, 'p3 must use its own ack (2), not legacy p2 ack (5)');
  assert.deepEqual(remaining(), [3, 4, 5], 'p3 history pruned only through seq 2');

  state.onlineSelfPid = 'p4';
  resetHistory();
  ctx.applyGuestAckFromSnapshot({ ack: 5, ackByPid: { p2: 5, p3: 5, p4: 4 } });
  assert.equal(state.guestAckSeq, 4);
  assert.deepEqual(remaining(), [5], 'p4 history pruned only through seq 4');

  state.onlineSelfPid = 'p3';
  resetHistory();
  ctx.applyGuestAckFromSnapshot({ ack: 5, ackByPid: { p2: 5, p3: 0, p4: 5 } });
  assert.equal(state.guestAckSeq, 0, 'other guests acking 5 must not prune p3 history');
  assert.deepEqual(remaining(), [1, 2, 3, 4, 5]);

  resetHistory();
  ctx.applyGuestAckFromSnapshot({ ack: 3 });
  assert.equal(state.guestAckSeq, 3, 'legacy ack fallback remains supported when ackByPid is absent');
  assert.deepEqual(remaining(), [4, 5]);

  resetHistory();
  ctx.applyGuestAckFromSnapshot({ ack: 3, ackByPid: { p2: 5 } });
  assert.equal(state.guestAckSeq, 3, 'legacy ack fallback when ackByPid lacks selfPid');
  assert.deepEqual(remaining(), [4, 5]);

  resetHistory();
  ctx.applyGuestAckFromSnapshot({ ack: 3, ackByPid: { p3: '5' } });
  assert.equal(state.guestAckSeq, 3, 'non-numeric per-pid ack falls back to legacy ack');
  assert.deepEqual(remaining(), [4, 5]);
  console.log('PASS ackByPid pruning: each guest prunes only with its own per-pid ack (legacy fallback intact)');
}

// ---------------------------------------------------------------------------
// 4. Host snapshots emit per-pid ackByPid for 2-4P rooms
// ---------------------------------------------------------------------------
{
  const { state, ctx } = makeClientContext();
  ctx.startOnlineMatch('gotham_tower', [
    { pid: 'p1', role: 'host', name: 'H', suit: 'vigilante' },
    { pid: 'p2', role: 'guest', name: 'G2', suit: 'vigilante' },
    { pid: 'p3', role: 'guest', name: 'G3', suit: 'catwoman' },
    { pid: 'p4', role: 'guest', name: 'G4', suit: 'vigilante' }
  ]);
  state.onlineRole = 'host';
  state.onlineSelfPid = 'p1';
  state.gameState = 'playing';
  state.remoteInputs.p2.ackSeq = 3;
  state.remoteInputs.p3.ackSeq = 7;
  state.remoteInputs.p4.ackSeq = 11;
  state.lastGuestAckSeq = 3;
  state.lastNetSnapshotAt = 0;
  const sent = [];
  state.onlineWs = { readyState: 1, bufferedAmount: 0, send: (raw) => sent.push(JSON.parse(raw)) };
  state.matchTime = 42.5;
  state.arenaLeft = 110;
  state.arenaRight = 850;
  ctx.sendOnlineHostSnapshot();
  assert.equal(sent.length, 1, 'snapshot must be sent');
  assert.deepEqual(sent[0].ackByPid, { p2: 3, p3: 7, p4: 11 });
  assert.equal(sent[0].ack, 3);
  assert.equal(sent[0].type, 'state');
  assert.equal(sent[0].fighters.length, 4);
  assert.deepEqual(sent[0].fighters.map(f => f[0]), ['p1', 'p2', 'p3', 'p4']);
  console.log('PASS host snapshot ackByPid: p2=3, p3=7, p4=11 emitted for 4 fighters');
}

// ---------------------------------------------------------------------------
// 5. Sudden Death for 3-4 tied leaders (real checkMatchEnd)
// ---------------------------------------------------------------------------
{
  const mkFighter = (id, stocks, damage, isPlayer = false) => ({
    id, name: id.toUpperCase(), stocks, damage, alive: true, isPlayer
  });
  function makeMatchContext() {
    const state = {
      onlineMode: true,
      onlineRole: 'host',
      selectedMode: 'tournament',
      storyActive: false,
      roundStage: 4,
      matchTime: 0,
      suddenDeath: false,
      arenaLeft: 110,
      arenaRight: 850,
      BASE_ARENA_LEFT: 110,
      BASE_ARENA_RIGHT: 850,
      fighters: [],
      playerStats: { hits: 0, parries: 0, kos: 0 },
      gameState: 'playing',
      clashes: 0,
      banner: '',
      finished: null,
      resetInputs: noop,
      sfxClash() { state.clashes++; },
      showBanner(text) { state.banner = text; },
      finishMatch(winner, line) { state.finished = { winnerId: winner.id, line }; }
    };
    const ctx = vm.createContext(state);
    vm.runInContext(extractFunctionBlock(html, 'function checkMatchEnd('), ctx);
    return { state, ctx };
  }

  // 4P all tied on stocks & damage -> all four leaders enter 160% Sudden Death.
  {
    const { state, ctx } = makeMatchContext();
    state.roundStage = 4;
    state.fighters = [
      mkFighter('p1', 2, 10, true),
      mkFighter('p2', 2, 10),
      mkFighter('p3', 2, 10),
      mkFighter('p4', 2, 10)
    ];
    ctx.checkMatchEnd();
    assert.equal(state.suddenDeath, true, '4P tied leaders must trigger sudden death');
    assert.equal(state.matchTime, 10);
    assert.equal(state.arenaLeft, 250);
    assert.equal(state.arenaRight, 710);
    assert.deepEqual(state.fighters.map(f => f.damage), [160, 160, 160, 160]);
    assert.equal(state.finished, null, 'sudden death must not declare a winner yet');
    assert.match(state.banner, /SUDDEN DEATH/);
    state.matchTime = 0; // later: sudden-death timer expires (or a KO leaves one fighter)
    ctx.checkMatchEnd();
    assert.ok(state.finished && ['p1', 'p2', 'p3', 'p4'].includes(state.finished.winnerId),
      'second evaluation after sudden death must resolve to a winner');
    assert.equal(state.clashes, 1, 'sudden death triggers exactly once');
  }

  // 3P with only the top two leaders tied on stocks & damage -> trailing fighter is removed from tie-break.
  {
    const { state, ctx } = makeMatchContext();
    state.roundStage = 3;
    state.fighters = [
      mkFighter('p1', 2, 20),
      mkFighter('p2', 2, 20),
      mkFighter('p3', 1, 5, true)
    ];
    ctx.checkMatchEnd();
    assert.equal(state.suddenDeath, true, '3P tied top leaders must trigger sudden death');
    assert.deepEqual(state.fighters.map(f => f.damage), [160, 160, 5], 'trailing fighter keeps damage');
    assert.deepEqual(state.fighters.map(f => f.alive), [true, true, false], 'trailing fighter excluded from tie-break');
    assert.equal(state.fighters[2].stocks, 0);
  }

  // 3P all tied on stocks & damage -> all three cursed.
  {
    const { state, ctx } = makeMatchContext();
    state.roundStage = 3;
    state.fighters = [mkFighter('p1', 1, 5), mkFighter('p2', 1, 5), mkFighter('p3', 1, 5)];
    ctx.checkMatchEnd();
    assert.equal(state.suddenDeath, true);
    assert.deepEqual(state.fighters.map(f => f.damage), [160, 160, 160]);
  }

  // 4P with a clear stock leader -> normal winner, no sudden death.
  {
    const { state, ctx } = makeMatchContext();
    state.roundStage = 4;
    state.fighters = [
      mkFighter('p1', 2, 40),
      mkFighter('p2', 1, 0, true),
      mkFighter('p3', 1, 0),
      mkFighter('p4', 1, 0)
    ];
    ctx.checkMatchEnd();
    assert.equal(state.suddenDeath, false, 'clear stock leader must not trigger sudden death');
    assert.ok(state.finished && state.finished.winnerId === 'p1');
  }

  // 2P classic final tie on stocks & damage.
  {
    const { state, ctx } = makeMatchContext();
    state.roundStage = 2;
    state.fighters = [mkFighter('p1', 2, 15, true), mkFighter('p2', 2, 15)];
    ctx.checkMatchEnd();
    assert.equal(state.suddenDeath, true);
    assert.deepEqual(state.fighters.map(f => f.damage), [160, 160]);
  }
  console.log('PASS suddenDeath 2-4P: only tied leaders (stocks+damage) enter 160% next-hit-wins; trailing fighters excluded');
}

console.log('PASS client_4p_state: all 2-4P client invariants verified against real index.html code');
