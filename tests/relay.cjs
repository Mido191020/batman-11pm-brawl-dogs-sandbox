'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Drive the actual room handlers with value-copying socket attachments.
const code = fs.readFileSync('worker/src/index.js', 'utf8');
const Room = vm.runInNewContext(code.slice(code.indexOf('export class BrawlRoom'), code.indexOf('export default'))
  .replace('export class', 'class') + '\nBrawlRoom', { DurableObject: class {} });

function fixture(inMatch) {
  const room = new Room();
  function socket(role, pid) {
    let state = { role, pid, code: 'TEST', inMatch };
    return {
      deserializeAttachment: () => ({ ...state }),
      serializeAttachment: value => { state = { ...value }; },
      messages: [],
      send(raw) { this.messages.push(JSON.parse(raw)); },
      close() {}
    };
  }
  const host = socket('host', 'p1'), guest = socket('guest', 'p2');
  room.ctx = { getWebSockets: () => [host, guest] };
  const event = (ws, kind) => room.webSocketMessage(ws, JSON.stringify({ type: 'event', kind, from: 'host' }));
  return { room, host, guest, event };
}

async function check() {
  const { host, guest, event } = fixture(true);
  for (const kind of ['fx', 'match_end']) await event(guest, kind);
  assert.deepEqual(host.messages, []);
  assert(host.deserializeAttachment().inMatch && guest.deserializeAttachment().inMatch);
  await event(guest, 'rematch_req');
  assert.equal(host.messages[0].from, 'guest');
  for (const kind of ['fx', 'match_end']) await event(host, kind);
  assert.deepEqual(guest.messages.map(m => m.kind), ['fx', 'match_end']);
  assert(!host.deserializeAttachment().inMatch && !guest.deserializeAttachment().inMatch);

  for (const role of ['host', 'guest']) {
    for (const playing of [false, true]) {
      const f = fixture(playing), left = f[role], survivor = left === f.host ? f.guest : f.host;
      await f.room.webSocketError(left);
      await f.room.webSocketClose(left);
      await f.event(left, 'fx');
      const promote = !playing && role === 'host';
      assert.deepEqual(survivor.messages.map(m => m.type),
        promote ? ['welcome', 'peer_left', 'room_state'] : ['peer_left', 'room_state']);
      const meta = survivor.deserializeAttachment();
      assert.equal(meta.inMatch, false);
      assert.equal(meta.role, role === 'host' && playing ? 'guest' : 'host');
      assert.deepEqual(survivor.messages.at(-1).players.map(p => p.role), [meta.role]);
    }
  }
  console.log('PASS host-only events, guest requests, single disconnect, match reset and lobby promotion');

  // 3-4 player room tests
  class FakeWS {
    constructor(meta = null) {
      this._meta = meta ? { ...meta } : null;
      this.messages = [];
      this.closed = null;
    }
    accept() {}
    send(raw) { this.messages.push(JSON.parse(raw)); }
    close(code, reason) { this.closed = { code, reason }; }
    deserializeAttachment() { return this._meta ? { ...this._meta } : null; }
    serializeAttachment(v) { this._meta = { ...v }; }
  }
  class FakeResp {
    constructor(body, init = {}) { this.body = body; this.status = init.status ?? 200; this.webSocket = init.webSocket; }
  }
  const Room4P = vm.runInNewContext(
    code.slice(code.indexOf('function sanitizeRoomCode'), code.indexOf('export default')).replace('export class', 'class') + '\nBrawlRoom',
    {
      DurableObject: class {},
      URL,
      Response: FakeResp,
      WebSocketPair: class { constructor() { this[0] = new FakeWS(); this[1] = new FakeWS(); return [this[0], this[1]]; } }
    }
  );
  const room = new Room4P();
  const sockets = [];
  room.ctx = { getWebSockets: () => sockets, acceptWebSocket: (ws) => sockets.push(ws) };
  const joinReq = { url: 'https://example.test/room/FOUR', headers: { get: (k) => k.toLowerCase() === 'upgrade' ? 'websocket' : null } };

  // Join 4 players
  for (let i = 0; i < 4; i++) await room.fetch(joinReq);
  assert.equal(sockets.length, 4);
  assert.deepEqual(sockets.map(s => s.deserializeAttachment().pid), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(sockets[0].deserializeAttachment().role, 'host');

  // 5th player rejected with Room is full
  const res5 = await room.fetch(joinReq);
  assert.equal(res5.status, 101);
  assert.equal(sockets.length, 4, '5th player must not be accepted into room');

  // Gap reuse: p3 leaves in lobby, next join reuses p3
  await room.webSocketClose(sockets[2]);
  await room.fetch(joinReq);
  const livePids = sockets.filter(s => !s.deserializeAttachment().disconnected).map(s => s.deserializeAttachment().pid).sort();
  assert.deepEqual(livePids, ['p1', 'p2', 'p3', 'p4']);

  // Solo host start rejected
  const soloRoom = new Room4P();
  const soloHost = new FakeWS({ pid: 'p1', role: 'host', code: 'SOLO', inMatch: false });
  soloRoom.ctx = { getWebSockets: () => [soloHost] };
  await soloRoom.webSocketMessage(soloHost, JSON.stringify({ type: 'start', arena: 'gotham_tower', seed: 7 }));
  assert.equal(soloHost.deserializeAttachment().inMatch, false, 'solo host must not start');
  assert.equal(soloHost.messages.length, 0);

  // Oversized payload dropped silently
  const [p1, p2, p3, p4] = sockets.filter(s => !s.deserializeAttachment().disconnected).sort((a, b) => a.deserializeAttachment().pid.localeCompare(b.deserializeAttachment().pid));
  for (const s of [p1, p2, p3, p4]) s.messages.length = 0;
  await room.webSocketMessage(p2, JSON.stringify({ type: 'input', pad: 'x'.repeat(4200) }));
  assert.equal(p1.messages.length, 0, 'payload > 4096 bytes must be dropped');

  // Guest event allowlist blocks arbitrary kinds
  await room.webSocketMessage(p2, JSON.stringify({ type: 'event', kind: 'spawn_crate' }));
  assert.equal(p1.messages.length, 0, 'non-allowlisted guest event must be dropped');

  // Start 4P match & verify frozen roster
  await room.webSocketMessage(p1, JSON.stringify({ type: 'start', arena: 'storm_spire', seed: 42 }));
  for (const s of [p1, p2, p3, p4]) {
    assert.equal(s.deserializeAttachment().inMatch, true);
    const startMsg = s.messages.find(m => m.type === 'start');
    assert.ok(startMsg && startMsg.players.length === 4);
  }

  // Late join during active match rejected
  const lateRes = await room.fetch(joinReq);
  assert.equal(lateRes.status, 101);
  assert.equal(sockets.filter(s => !s.deserializeAttachment().disconnected).length, 4);

  // Spoofed pid on guest input is overwritten by attachment pid
  p1.messages.length = 0;
  await room.webSocketMessage(p3, JSON.stringify({ type: 'input', pid: 'p2', seq: 9, l: true }));
  assert.equal(p1.messages.length, 1);
  assert.equal(p1.messages[0].pid, 'p3', 'server must stamp sender attachment pid');

  // Host state fans out to all 3 live guests
  for (const g of [p2, p3, p4]) g.messages.length = 0;
  await room.webSocketMessage(p1, JSON.stringify({ type: 'state', ack: 9, fighters: [] }));
  for (const g of [p2, p3, p4]) assert.equal(g.messages[0].type, 'state');

  // Guest mid-match disconnect keeps remaining 3 players inMatch: true
  await room.webSocketClose(p3);
  assert.equal(p1.deserializeAttachment().inMatch, true);
  assert.equal(p2.deserializeAttachment().inMatch, true);
  assert.equal(p4.deserializeAttachment().inMatch, true);
  const leftMsg = p1.messages.find(m => m.type === 'peer_left');
  assert.equal(leftMsg.pid, 'p3');

  // Lobby host disconnect with 3 seats promotes lowest-pid survivor (p2 -> host)
  const promoRoom = new Room4P();
  const q1 = new FakeWS({ pid: 'p1', role: 'host', code: 'PRMO', inMatch: false });
  const q2 = new FakeWS({ pid: 'p2', role: 'guest', code: 'PRMO', inMatch: false });
  const q3 = new FakeWS({ pid: 'p3', role: 'guest', code: 'PRMO', inMatch: false });
  promoRoom.ctx = { getWebSockets: () => [q1, q2, q3] };
  await promoRoom.webSocketClose(q1);
  assert.equal(q2.deserializeAttachment().role, 'host');
  assert.equal(q3.deserializeAttachment().role, 'guest');

  // Negative-case security assertions: Infinity fx coords, unknown host event.kind, mid-match join, pre-match match_end, rate cap
  const secRoom = new Room4P();
  const s1 = new FakeWS({ pid: 'p1', role: 'host', code: 'SECU', inMatch: true, name: 'Host', suit: 'vigilante' });
  const s2 = new FakeWS({ pid: 'p2', role: 'guest', code: 'SECU', inMatch: true, name: 'Guest', suit: 'vigilante' });
  secRoom.ctx = { getWebSockets: () => [s1, s2] };
  await secRoom.webSocketMessage(s1, JSON.stringify({ type: 'event', kind: 'fx', fx: 'hit', x: 'Infinity', y: '-Infinity' }));
  assert.equal(s2.messages.length, 1);
  assert.equal(s2.messages[0].x, 0, 'Infinity fx.x must coerce to 0');
  assert.equal(s2.messages[0].y, 0, '-Infinity fx.y must coerce to 0');
  s2.messages.length = 0;
  await secRoom.webSocketMessage(s1, JSON.stringify({ type: 'event', kind: 'forged_kind' }));
  assert.equal(s2.messages.length, 0, 'unknown host event.kind must be dropped');
  await secRoom.webSocketMessage(s2, JSON.stringify({ type: 'join', name: 'RenamedMidMatch', suit: 'cyber' }));
  assert.equal(s2.deserializeAttachment().name, 'Guest', 'mid-match join must be ignored');
  s1.serializeAttachment({ ...s1.deserializeAttachment(), inMatch: false });
  s2.serializeAttachment({ ...s2.deserializeAttachment(), inMatch: false });
  await secRoom.webSocketMessage(s1, JSON.stringify({ type: 'event', kind: 'match_end', winnerId: 'p1' }));
  assert.equal(s2.messages.length, 0, 'match_end outside inMatch must be ignored');
  s1.messages.length = 0;
  for (let i = 0; i < 405; i++) {
    await secRoom.webSocketMessage(s2, JSON.stringify({ type: 'ping', t: i }));
  }
  assert.ok(s2.messages.filter(m => m.type === 'pong').length <= Room4P.RATE_MAX_MSGS, 'per-socket rate cap must drop excess messages');
  console.log('PASS 4P room: capacity, gap reuse, late-join block, solo-start block, pid stamping, state fanout, allowlist, mid-match guest loss, lobby promotion, security negative cases');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
