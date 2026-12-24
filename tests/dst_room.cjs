'use strict';

/**
 * Deterministic Simulation Test (DST) for the real BrawlRoom Durable Object.
 *
 * Runs 1,000 seeded chaotic steps (joins, lobby/match disconnects, duplicate
 * error+close events, spoofed pids, oversized payloads, hostile event kinds,
 * late joins, rapid start/match_end/rematch traffic) against the ACTUAL
 * worker/src/index.js code and checks security/state invariants after every
 * step. On failure the exact seed is printed for instant reproduction:
 *
 *   DST_SEED=<seed> node tests/dst_room.cjs
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SEED = Number(process.env.DST_SEED || 9042026);
const STEPS = Number(process.env.DST_STEPS || 1000);

function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const code = fs.readFileSync(path.join(ROOT, 'worker/src/index.js'), 'utf8');
const roomCode = code.slice(code.indexOf('function sanitizeRoomCode'), code.indexOf('export default'))
  .replace('export class BrawlRoom', 'class BrawlRoom') + '\nBrawlRoom';

class FakeWS {
  constructor() {
    this._meta = null;
    this.sent = [];
    this.closed = null;
  }
  accept() {}
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close(code, reason) { this.closed = { code, reason }; }
  deserializeAttachment() { return this._meta ? { ...this._meta } : null; }
  serializeAttachment(value) { this._meta = { ...value }; }
}

let lastPair = null;
class FakeWebSocketPair {
  constructor() {
    this[0] = new FakeWS();
    this[1] = new FakeWS();
    lastPair = [this[0], this[1]];
    return [this[0], this[1]];
  }
}
class FakeResponse {
  constructor(body, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.webSocket = init.webSocket;
  }
}

const BrawlRoom = vm.runInNewContext(roomCode, {
  DurableObject: class {},
  URL,
  Response: FakeResponse,
  WebSocketPair: FakeWebSocketPair
});

const room = new BrawlRoom();
const sockets = [];
room.ctx = {
  getWebSockets: () => sockets.slice(),
  acceptWebSocket(ws) { sockets.push(ws); }
};

const joinRequest = {
  url: 'https://dst.example/room/CHAOS',
  headers: { get: (k) => (k.toLowerCase() === 'upgrade' ? 'websocket' : null) }
};

const GUEST_EVENTS = ['emote', 'rematch_req'];
const FORGED_EVENTS = ['match_end', 'fx', 'spawn_crate', 'rematch_ready', 'forged', '', null];
const HOST_EVENTS = ['match_end', 'fx', 'rematch_req', 'emote'];
const ARENAS = ['gotham_tower', 'neon_helipad', 'storm_spire'];

function liveSockets() {
  return sockets.filter((s) => {
    const m = s.deserializeAttachment();
    return m && !m.disconnected;
  });
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function stepSummary(seed, step, action) {
  return `[DST seed=${seed} step=${step}/${STEPS} action=${action}]`;
}

async function run() {
  const rng = mulberry32(SEED);
  let checkpoints = 0;
  const startAt = Date.now();

  // Kick off with two seats so match actions are immediately reachable.
  await room.fetch(joinRequest);
  await room.fetch(joinRequest);

  for (let step = 0; step < STEPS; step++) {
    const roll = rng();
    const action = roll < 0.16 ? 'join'
      : roll < 0.22 ? 'profile_join'
      : roll < 0.42 ? 'input_spoof'
      : roll < 0.50 ? 'host_start'
      : roll < 0.58 ? 'state_fanout'
      : roll < 0.74 ? 'event_allowlist'
      : roll < 0.90 ? 'disconnect_duplicate'
      : 'protocol_garbage';
    for (const s of sockets) s.sent.length = 0;

    let sender = null; // socket that sent a protocol message this step
    let senderRole = null;
    let senderPid = null;
    let expectedHostStart = false;
    let expectedHostState = false;
    let expectedGuestInputPid = null;
    let expectedGuestEvent = null;
    let disconnectTarget = null;
    let wasDisconnected = false;
    let duplicateCloseSameStep = false;
    let joinAccepted = false;
    let joinRejected = false;

    const live = liveSockets();

    if (roll < 0.16) {
      // New join attempt (accepted, rejected when full, or rejected mid-match).
      const beforeLen = sockets.length;
      const res = await room.fetch(joinRequest);
      if (sockets.length > beforeLen) {
        joinAccepted = true;
        assert.equal(res.status, 101, 'accepted join must upgrade');
      } else {
        joinRejected = true;
        assert.equal(res.status, 101, 'rejected join still upgrades then errors');
        const rejected = lastPair[1];
        assert.ok(rejected.sent.some((m) => m.type === 'error'), 'rejected join must receive error');
        assert.ok(rejected.closed && rejected.closed.code === 1008, 'rejected join must close 1008');
      }
    } else if (roll < 0.22 && live.length > 0) {
      // Profile join update (name/suit/batStyle sanitization under pressure).
      sender = pick(rng, live);
      senderRole = sender.deserializeAttachment().role;
      senderPid = sender.deserializeAttachment().pid;
      const raw = {
        type: 'join',
        name: rng() < 0.3 ? 'X'.repeat(80) : '  ' + pick(rng, ['Bat', 'Cat', 'Rose', '  ']) + '  ',
        suit: 'S'.repeat(rng() < 0.3 ? 100 : 6),
        batStyle: rng() < 0.5 ? { ears: 'e'.repeat(40), emblem: 'm'.repeat(40), trim: 't'.repeat(40), evil: true } : 'bad'
      };
      await room.webSocketMessage(sender, JSON.stringify(raw));
    } else if (roll < 0.42 && live.length > 0) {
      // Guest/host input traffic with spoofed pid attempts.
      sender = pick(rng, live);
      senderRole = sender.deserializeAttachment().role;
      senderPid = sender.deserializeAttachment().pid;
      if (senderRole === 'guest') expectedGuestInputPid = senderPid;
      const payload = {
        type: 'input',
        pid: pick(rng, ['p1', 'p2', 'p3', 'p4', 'owner', '']),
        seq: Math.floor(rng() * 1000),
        l: rng() < 0.5, r: rng() < 0.5, d: rng() < 0.2,
        j: rng() < 0.2, cut: rng() < 0.2, p: rng() < 0.4, pa: rng() < 0.1,
        da: rng() < 0.1, b: rng() < 0.1, s: rng() < 0.1
      };
      await room.webSocketMessage(sender, JSON.stringify(payload));
    } else if (roll < 0.50 && live.length > 0) {
      // Host start attempt (may be solo, may be during active match).
      const host = live.find((s) => s.deserializeAttachment().role === 'host');
      if (host) {
        sender = host;
        senderRole = 'host';
        senderPid = host.deserializeAttachment().pid;
        const canStart = live.length >= 2 && live.length <= 4;
        expectedHostStart = canStart;
        await room.webSocketMessage(host, JSON.stringify({
          type: 'start',
          arena: pick(rng, ARENAS),
          seed: Math.floor(rng() * 100000),
          players: [{ pid: 'p2', role: 'host', name: 'FORGED' }]
        }));
      } else {
        await room.fetch(joinRequest);
      }
    } else if (roll < 0.58 && live.length > 0) {
      // Host state snapshot fanout (guests must never pass this off as host).
      sender = pick(rng, live);
      senderRole = sender.deserializeAttachment().role;
      senderPid = sender.deserializeAttachment().pid;
      expectedHostState = senderRole === 'host';
      await room.webSocketMessage(sender, JSON.stringify({
        type: 'state',
        ack: Math.floor(rng() * 50),
        ackByPid: { p2: Math.floor(rng() * 50), p3: Math.floor(rng() * 50), p4: Math.floor(rng() * 50) },
        fighters: []
      }));
    } else if (roll < 0.74 && live.length > 0) {
      // Event traffic: host legit events + guest legitimate/forged events.
      sender = pick(rng, live);
      senderRole = sender.deserializeAttachment().role;
      senderPid = sender.deserializeAttachment().pid;
      const kind = senderRole === 'host' ? pick(rng, HOST_EVENTS) : (rng() < 0.45 ? pick(rng, GUEST_EVENTS) : pick(rng, FORGED_EVENTS));
      if (senderRole === 'guest' && GUEST_EVENTS.includes(kind)) expectedGuestEvent = kind;
      await room.webSocketMessage(sender, JSON.stringify({
        type: 'event', kind, from: 'host', pid: 'p1', winnerId: 'p1', reason: 'host says so'
      }));
    } else if (roll < 0.90) {
      // Disconnects: gap leaves, duplicate error+close, repeated closes.
      const pool = sockets.length > 0 ? sockets : [];
      if (pool.length > 0) {
        disconnectTarget = pick(rng, pool);
        wasDisconnected = !!disconnectTarget.deserializeAttachment().disconnected;
        const mode = Math.floor(rng() * 3);
        if (wasDisconnected) {
          duplicateCloseSameStep = true;
          await room.webSocketError(disconnectTarget);
          await room.webSocketClose(disconnectTarget);
        } else if (mode === 0) {
          await room.webSocketClose(disconnectTarget);
        } else if (mode === 1) {
          await room.webSocketError(disconnectTarget);
        } else {
          duplicateCloseSameStep = true;
          await room.webSocketError(disconnectTarget);
          await room.webSocketClose(disconnectTarget);
        }
      }
    } else {
      // Protocol garbage: malformed JSON, oversized payloads, pings, unknown types.
      const pool = live.length > 0 ? live : sockets;
      if (pool.length > 0) {
        sender = pick(rng, pool);
        senderRole = sender.deserializeAttachment()?.role || null;
        senderPid = sender.deserializeAttachment()?.pid || null;
        const mode = Math.floor(rng() * 5);
        if (mode === 0) {
          await room.webSocketMessage(sender, '{broken_json');
        } else if (mode === 1) {
          await room.webSocketMessage(sender, JSON.stringify({ type: 'ping', t: step }));
        } else if (mode === 2) {
          await room.webSocketMessage(sender, JSON.stringify({ type: 'input', pad: 'x'.repeat(4100) }));
        } else if (mode === 3) {
          await room.webSocketMessage(sender, JSON.stringify({ type: 'event', kind: 'fx', pad: 'x'.repeat(4200) }));
        } else {
          await room.webSocketMessage(sender, JSON.stringify({ type: pick(rng, ['__proto__', 'constructor', '', null, 7, 'unknown']), pid: 'p1' }));
        }
      }
    }

    // ---------------- Invariants after EVERY step ----------------
    const prefix = stepSummary(SEED, step, action);
    const liveNow = liveSockets();
    const metas = liveNow.map((s) => s.deserializeAttachment());

    assert.ok(liveNow.length <= 4, `${prefix} liveSeats ${liveNow.length} > 4`);
    const liveHosts = metas.filter((m) => m.role === 'host');
    assert.ok(liveHosts.length <= 1, `${prefix} liveHosts ${liveHosts.length} > 1`);
    const livePids = metas.map((m) => m.pid);
    assert.equal(new Set(livePids).size, livePids.length, `${prefix} duplicate live pid: ${livePids.join(',')}`);

    // getRoomPlayers must only list live sockets and match live seat pids exactly.
    const players = room.getRoomPlayers();
    const playerPids = players.map((p) => p.pid);
    const liveSet = new Set(livePids);
    assert.equal(new Set(playerPids).size, playerPids.length, `${prefix} duplicate player pid in getRoomPlayers`);
    assert.equal(playerPids.length, liveNow.length, `${prefix} getRoomPlayers returned ${playerPids.length}, live=${liveNow.length}`);
    for (const p of players) {
      assert.ok(liveSet.has(p.pid), `${prefix} disconnected socket leaked into getRoomPlayers: ${p.pid}`);
    }

    // A match can only be active with >= 2 live seats and a live host.
    const inMatchCount = metas.filter((m) => m.inMatch).length;
    if (inMatchCount > 0) {
      assert.ok(liveNow.length >= 2, `${prefix} inMatch with fewer than 2 live seats`);
      assert.equal(liveHosts.length, 1, `${prefix} inMatch without exactly one live host`);
    }

    // Inspect every message emitted during this step.
    let startMsgs = 0;
    for (const to of sockets) {
      let peerLeftForTarget = 0;
      for (const msg of to.sent) {
        if (msg.type === 'start') {
          startMsgs++;
          assert.ok(expectedHostStart, `${prefix} forged start emitted (sender role=${senderRole})`);
        }
        if (msg.type === 'state') {
          assert.ok(expectedHostState, `${prefix} forged state emitted (sender role=${senderRole})`);
        }
        if (msg.type === 'input') {
          assert.ok(expectedGuestInputPid, `${prefix} input emitted from non-guest`);
          assert.equal(msg.pid, expectedGuestInputPid, `${prefix} guest input pid spoofed: ${msg.pid}`);
        }
        if (msg.type === 'event') {
          assert.ok(sender, `${prefix} event emitted without sender`);
          assert.equal(msg.from, senderRole, `${prefix} event from field does not match sender role`);
          assert.equal(msg.pid, senderPid, `${prefix} event pid stamped from wrong attachment`);
          if (senderRole === 'guest') {
            assert.ok(GUEST_EVENTS.includes(msg.kind), `${prefix} guest event kind leaked: ${String(msg.kind)}`);
            assert.notEqual(msg.kind, 'match_end', `${prefix} guest forged match_end`);
            assert.notEqual(msg.kind, 'fx', `${prefix} guest forged fx`);
          }
        }
        if (msg.type === 'room_state') {
          const listed = new Set((msg.players || []).map((p) => p.pid));
          for (const pid of listed) {
            assert.ok(liveSet.has(pid), `${prefix} room_state leaked disconnected pid ${pid}`);
          }
        }
        if (msg.type === 'peer_left' && disconnectTarget) {
          const m = disconnectTarget.deserializeAttachment();
          if (m && m.pid === msg.pid) peerLeftForTarget++;
        }
        if (msg.type === 'welcome') {
          assert.ok(msg.role === 'host' || msg.role === 'guest', `${prefix} invalid welcome role`);
        }
      }
      assert.ok(peerLeftForTarget <= 1, `${prefix} duplicate disconnect emitted ${peerLeftForTarget} peer_left messages to one peer`);
    }

    // Duplicate close/error must be a single logical disconnect (idempotent).
    if (disconnectTarget && wasDisconnected) {
      assert.equal(sockets.reduce((n, s) => n + s.sent.length, 0), 0, `${prefix} duplicate close sent messages`);
    }
    if (!expectedHostStart) assert.equal(startMsgs, 0, `${prefix} unexpected start broadcast`);

    // New sockets accepted by fetch must get unique pids and a valid role.
    if (joinAccepted) {
      const fresh = sockets[sockets.length - 1].deserializeAttachment();
      assert.ok(fresh && SEAT_PID_RE.test(fresh.pid), `${prefix} accepted socket received invalid pid ${fresh && fresh.pid}`);
      assert.ok(fresh.role === 'host' || fresh.role === 'guest', `${prefix} accepted socket has invalid role`);
    }
    checkpoints++;
  }

  const ms = Date.now() - startAt;
  console.log(`PASS DST room: ${STEPS}/${STEPS} seeded chaotic steps, ${checkpoints} invariant checkpoints passed (seed=${SEED}, ${ms}ms)`);
}

const SEAT_PID_RE = /^p[1-4]$/;

run().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
