'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const slice = (start, end) => {
  const i = html.indexOf(start);
  const j = html.indexOf(end, i + start.length);
  assert(i > 0 && j > i, `missing slice ${start} .. ${end}`);
  return html.slice(i, j);
};

// --- 1. Relay identity invariant: ONVO guest must NEVER fall back to Cloudflare relay ---
{
  let relayOpens = 0;
  let roomReturns = 0;
  let lobbyExits = 0;
  let toasts = [];
  const state = {
    onlineWs: { __isOnvoBridge: true, readyState: 1 },
    onlineRole: 'guest',
    onlineRoomCode: 'ONVO1234',
    remoteInputs: {},
    onlineGuestDisconnected: false,
    backToOnlineRoom: (msg) => { roomReturns++; if (msg) toasts.push(msg); },
    goToLobby: () => { lobbyExits++; state.onlineWs = null; },
    showMobileToast: (msg) => { toasts.push(msg); },
    showBanner: () => {},
    connectOnlineRoom: () => { relayOpens++; },
    openOnlineSocket: () => { relayOpens++; },
    document: { getElementById: () => ({ classList: { remove: () => {} } }) }
  };

  vm.runInNewContext([
    slice('  function isOnvoRoom()', '\n  }\n') + '\n  }\n',
    slice('  function rejoinOnlineRoom(code)', '\n  }\n') + '\n  }\n',
    slice('  function peerLeftFight(msg)', '\n  }\n') + '\n  }\n'
  ].join('\n'), state);

  // Case A: peerLeftFight with host leaving in ONVO room must stay in ONVO room, zero relay opens
  state.peerLeftFight({ role: 'host', pid: 'p1', playing: true });
  assert.equal(relayOpens, 0, 'peerLeftFight must not open Cloudflare relay for ONVO room');
  assert.equal(lobbyExits, 0, 'peerLeftFight must not destroy ONVO bridge via goToLobby()');
  assert.equal(roomReturns, 1, 'peerLeftFight must return ONVO guest to platform room');

  // Case B: direct rejoinOnlineRoom call while on ONVO bridge must not open Cloudflare relay
  state.rejoinOnlineRoom('ONVO1234');
  assert.equal(relayOpens, 0, 'rejoinOnlineRoom must not open Cloudflare relay for ONVO room');
  assert.equal(roomReturns, 2, 'rejoinOnlineRoom must route ONVO guest back to platform room');
}

// --- 2. Host clock invariant: ONVO host starts Worker clock even when document.hidden === false ---
{
  let now = 1000;
  let updates = 0;
  let workersCreated = 0;
  let workersTerminated = 0;
  let activeWorker = null;

  class MockWorker {
    constructor() {
      workersCreated++;
      this.onmessage = null;
      activeWorker = this;
    }
    terminate() {
      workersTerminated++;
      if (activeWorker === this) activeWorker = null;
    }
  }

  const state = {
    document: { hidden: false, addEventListener: () => {} },
    performance: { now: () => now },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    Blob: class MockBlob {},
    Worker: MockWorker,
    onlineWs: { __isOnvoBridge: true, readyState: 1 },
    onlineMode: true,
    onlineRole: 'host',
    gameState: 'playing',
    FIXED_DT: 1 / 60,
    accumulator: 0,
    lastTime: 1000,
    totalFixedTicks: 0,
    update: () => { updates++; }
  };

  vm.runInNewContext([
    slice('  function isOnvoRoom()', '\n  }\n') + '\n  }\n',
    slice('  let hiddenHostClock = null;', '  document.addEventListener(\'visibilitychange\', syncHiddenHostClock);')
  ].join('\n'), state);

  // Active ONVO host with document.hidden === false MUST start the Worker clock
  state.syncHiddenHostClock();
  assert.equal(workersCreated, 1, 'ONVO host must start Worker clock even when document.hidden is false');
  assert(activeWorker && typeof activeWorker.onmessage === 'function', 'Worker onmessage handler must be attached');

  // If rAF recently ran (<34ms ago) while visible, Worker tick should yield (0 extra updates)
  now += 16;
  activeWorker.onmessage();
  assert.equal(updates, 0, 'Worker clock must yield when rAF is healthy (<34ms)');

  // If rAF stalls for 200ms while visible (throttled/offscreen iframe), Worker tick MUST advance simulation
  now += 200;
  activeWorker.onmessage();
  assert(updates >= 12, `Worker clock must advance stalled host simulation (got ${updates} ticks)`);

  // When match ends, syncHiddenHostClock must terminate the Worker cleanly
  state.gameState = 'lobby';
  state.syncHiddenHostClock();
  assert.equal(workersTerminated, 1, 'Worker clock must terminate when match ends');
}

console.log('PASS onvo_clock_relay: relay identity invariant + ONVO host Worker clock invariant');
