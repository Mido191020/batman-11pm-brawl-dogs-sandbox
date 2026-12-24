'use strict';

/**
 * Layer 2: Deterministic Seeded Fuzzing against the ACTUAL repository code.
 * Zero toy re-implementations: loads and executes real functions from
 * index.html, worker/src/index.js, and sw.js inside isolated Node vm contexts.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const SEED = Number(process.env.FUZZ_SEED || 11002026);

function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

const rng = mulberry32(SEED);
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/src/index.js'), 'utf8');
const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

let totalTrials = 0;

// ---------------------------------------------------------------------------
// 1. REAL storyPortrait(ch) fuzzing (1,000 hostile trials)
// ---------------------------------------------------------------------------
{
  const fnCode = extractFunctionBlock(indexHtml, 'function storyPortrait(');
  const sandbox = {
    Number,
    COSTUMES: [{ img: 'data:image/svg+xml;base64,DEFAULT' }],
    BOT_POOL: [
      { costume: { img: 'data:image/svg+xml;base64,BOT0' } },
      { costume: { img: 'data:image/svg+xml;base64,BOT1' } },
      { costume: { img: 'data:image/svg+xml;base64,BOT2' } },
      { costume: { img: 'data:image/svg+xml;base64,BOT3' } }
    ]
  };
  vm.createContext(sandbox);
  vm.runInContext(fnCode, sandbox);

  const hostilePool = [
    -999, -1, -0, 0, 1, 2, 3, 4, 5, 6, 7, 99, 1.5, NaN, Infinity, -Infinity,
    null, undefined, '', '1', '5', 'NaN', {}, [], true, false
  ];

  for (let i = 0; i < 1000; i++) {
    const input = i < hostilePool.length
      ? hostilePool[i]
      : (rng() < 0.5 ? Math.floor((rng() - 0.3) * 20) : (rng() * 10 - 2));
    const out = sandbox.storyPortrait(input);
    assert.strictEqual(typeof out, 'string', `storyPortrait(${String(input)}) must return string`);
    assert.ok(out.length > 0, `storyPortrait(${String(input)}) returned empty string`);
    totalTrials++;
  }
}

// ---------------------------------------------------------------------------
// 2. REAL drawArena() Safari IndexSizeError crop fuzzing (500 trials)
// ---------------------------------------------------------------------------
{
  const fnCode = extractFunctionBlock(indexHtml, 'function drawArena(');
  const noop = () => {};
  const safariCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    save: noop,
    restore: noop,
    clearRect: noop,
    drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
      if (arguments.length === 9) {
        if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sw) || !Number.isFinite(sh)) {
          throw new RangeError(`Non-finite drawImage crop: ${sx},${sy},${sw},${sh}`);
        }
        if (sx < 0 || sy < 0 || sw <= 0 || sh <= 0) {
          throw new RangeError(`Safari IndexSizeError: invalid source rect (${sx},${sy},${sw},${sh})`);
        }
        if (sx + sw > img.width + 1e-6 || sy + sh > img.height + 1e-6) {
          throw new RangeError(
            `Safari IndexSizeError: source rect (${sx}+${sw}=${sx + sw}) exceeds canvas width (${img.width})`
          );
        }
      }
    }
  };

  const sandbox = {
    Math,
    Number,
    performance: { now: () => 12345 },
    ctx: safariCtx,
    cachedBodyGrad: '#1e293b',
    ARENA_Y: 420,
    WORLD_H: 540,
    WORLD_W: 960,
    BASE_ARENA_LEFT: 110,
    arenaLeft: 110,
    arenaRight: 850,
    matchTime: 45,
    gameState: 'playing',
    lightningFlash: 0,
    rainTimer: 0,
    deckArtCanvas: { width: 740, height: 120 },
    getActiveArena: () => ({ deck: '#2a3347', accent: '#f5b041', rim: '#f8fafc', hasLightning: false, vents: [], platforms: [] }),
    getActivePlatforms: () => [],
    spectators: [],
    roundRect: noop
  };
  vm.createContext(sandbox);
  vm.runInContext(fnCode, sandbox);

  for (let i = 0; i < 500; i++) {
    const baseLeft = Math.floor(rng() * 200);
    const canvasW = i % 17 === 0 ? 0 : Math.floor(rng() * 900) + 1;
    const left = baseLeft + Math.floor((rng() - 0.25) * 950);
    const width = i % 13 === 0 ? -Math.floor(rng() * 50) : Math.floor(rng() * 1200);
    sandbox.BASE_ARENA_LEFT = baseLeft;
    sandbox.arenaLeft = left;
    sandbox.arenaRight = left + width;
    sandbox.matchTime = i % 7 === 0 ? 10 : 60;
    sandbox.deckArtCanvas = i % 23 === 0 ? null : { width: canvasW, height: 120 };
    sandbox.lightningFlash = rng() < 0.2 ? rng() : 0;
    sandbox.drawArena();
    totalTrials++;
  }
}

// ---------------------------------------------------------------------------
// 3. REAL worker/src/index.js BrawlRoom fuzzing (500 hostile WS trials)
// ---------------------------------------------------------------------------
{
  const transformed = workerSrc
    .replace(/^import\s+.*$/gm, '')
    .replace(/export\s+class\s+BrawlRoom\s+extends\s+DurableObject/, 'class BrawlRoom')
    .replace(/export\s+default\s+\{[\s\S]*$/, '')
    + '\nmodule.exports = { BrawlRoom };\n';

  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    JSON, Math, Number, String, Array, Object, Set, Map, Date, RegExp, Error,
    Response: globalThis.Response,
    WebSocketPair: function WebSocketPair() { return [{}, {}]; }
  };
  vm.createContext(sandbox);
  vm.runInContext(transformed, sandbox);
  const { BrawlRoom } = mod.exports;

  function makeSocket(role, pid, code = 'TEST') {
    let attachment = { pid, role, name: role, suit: 'vigilante', batStyle: null, inMatch: false, disconnected: false, code };
    const sent = [];
    return {
      sent,
      send(data) { sent.push(JSON.parse(data)); },
      close() { attachment = { ...attachment, disconnected: true }; },
      serializeAttachment(v) { attachment = v; },
      deserializeAttachment() { return attachment; }
    };
  }

  const hostWs = makeSocket('host', 'p1');
  const guestWs = makeSocket('guest', 'p2');
  const guest3Ws = makeSocket('guest', 'p3');
  const guest4Ws = makeSocket('guest', 'p4');
  const ghostWs = makeSocket('guest', 'p2');
  ghostWs.serializeAttachment({ ...ghostWs.deserializeAttachment(), disconnected: true });

  const sockets = [hostWs, guestWs, guest3Ws, guest4Ws, ghostWs];
  const allGuests = [guestWs, guest3Ws, guest4Ws];
  const room = new BrawlRoom();
  room.ctx = { getWebSockets: () => sockets };
  room.env = {};

  const hostileTypes = ['join', 'start', 'input', 'state', 'ping', 'event', '__proto__', '', 123, null];
  const hostileKinds = ['match_end', 'fx', 'rematch_req', 'emote', 'forged', '', null];

  for (let i = 0; i < 500; i++) {
    hostWs.sent.length = 0;
    for (const g of allGuests) g.sent.length = 0;
    const sender = rng() < 0.7 ? allGuests[Math.floor(rng() * allGuests.length)] : hostWs;
    const isHost = sender === hostWs;

    let raw;
    if (rng() < 0.12) {
      raw = '{broken_json' + i;
    } else {
      const type = hostileTypes[Math.floor(rng() * hostileTypes.length)];
      const kind = hostileKinds[Math.floor(rng() * hostileKinds.length)];
      const huge = 'X'.repeat(Math.floor(rng() * 120));
      raw = JSON.stringify({
        type,
        kind,
        pid: 'p2', // Attempt to spoof another seat
        name: rng() < 0.5 ? huge : '  ',
        suit: huge,
        batStyle: rng() < 0.5 ? { ears: huge, emblem: huge, trim: huge, extra: 'dropme' } : 'invalid',
        t: rng() < 0.5 ? 'NaN' : i,
        arena: 'gotham_tower',
        seed: i
      });
    }

    room.webSocketMessage(sender, raw);

    // Hard security invariants:
    if (!isHost) {
      const senderPid = sender.deserializeAttachment().pid;
      for (const m of hostWs.sent) {
        assert.notStrictEqual(m.type, 'start', 'Guest forged start!');
        assert.notStrictEqual(m.type, 'state', 'Guest forged state!');
        if (m.type === 'input') {
          assert.strictEqual(m.pid, senderPid, 'Guest spoofed input pid!');
        }
        if (m.type === 'event') {
          assert.notStrictEqual(m.kind, 'match_end', 'Guest forged match_end!');
          assert.notStrictEqual(m.kind, 'fx', 'Guest forged fx!');
          assert.ok(m.kind === 'emote' || m.kind === 'rematch_req', `Non-allowlisted guest event leaked: ${m.kind}`);
        }
      }
    }
    const meta = sender.deserializeAttachment();
    assert.ok(meta.name.length <= 16, `Name exceeded 16 chars: ${meta.name.length}`);
    assert.ok(meta.suit.length <= 24, `Suit exceeded 24 chars: ${meta.suit.length}`);
    if (meta.batStyle) {
      assert.ok(meta.batStyle.ears.length <= 16);
      assert.ok(meta.batStyle.emblem.length <= 16);
      assert.ok(meta.batStyle.trim.length <= 16);
      assert.strictEqual(meta.batStyle.extra, undefined, 'Unsanitized batStyle key leaked');
    }
    totalTrials++;
  }
}

// ---------------------------------------------------------------------------
// 4. REAL sw.js cache key isolation & resilience fuzzing (200 trials)
// ---------------------------------------------------------------------------
(async () => {
  const ROOT_URL = 'https://brawl.example/app/';
  const store = new Map();
  const listeners = {};
  let nextFetchBehavior = () => Promise.resolve(new Response('ok', { status: 200 }));

  const swSandbox = {
    URL,
    Request,
    Response,
    Promise,
    AbortController,
    setTimeout,
    clearTimeout,
    caches: {
      async open() {
        return {
          async put(k, v) { store.set(String(k), v); },
          async match(k) { return store.get(String(k)) || undefined; },
          async addAll() {}
        };
      },
      async keys() { return ['batman-11pm-v2']; },
      async delete() { return true; }
    },
    fetch: (...args) => nextFetchBehavior(...args),
    self: {
      registration: { scope: ROOT_URL },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
      addEventListener(name, fn) { listeners[name] = fn; }
    }
  };
  vm.createContext(swSandbox);
  vm.runInContext(swSrc, swSandbox);

  for (let i = 0; i < 200; i++) {
    const mode = i % 5;
    const roomCode = 'RM' + String(i).padStart(4, '0');
    const url = mode === 0
      ? `${ROOT_URL}?room=${roomCode}&invite=1#clash`
      : mode === 1
        ? `${ROOT_URL}index.html?v=${i}`
        : mode === 2
          ? `${ROOT_URL}manifest.json?ts=${i}`
          : `${ROOT_URL}other-${i}.png`;

    if (mode === 3) {
      nextFetchBehavior = () => Promise.reject(new Error('offline'));
    } else if (mode === 4) {
      nextFetchBehavior = () => Promise.resolve(new Response('err', { status: 502 }));
    } else {
      nextFetchBehavior = () => Promise.resolve(new Response('<html>ok</html>', { status: 200 }));
    }

    let responded = null;
    const req = new Request(url, { method: i % 19 === 0 ? 'POST' : 'GET' });
    listeners.fetch({
      request: req,
      respondWith(p) { responded = p; }
    });
    if (responded) {
      const res = await responded;
      assert.ok(res instanceof Response, 'SW must always resolve to a Response');
    }

    for (const k of store.keys()) {
      assert.ok(!k.includes('?') && !k.includes('#'), `SW leaked invite/query key into cache: ${k}`);
    }
    totalTrials++;
  }

  console.log(`PASS real-code fuzzer: ${totalTrials}/${totalTrials} hostile trials passed (seed=${SEED})`);
})().catch((err) => {
  console.error('FAIL real-code fuzzer:', err);
  process.exit(1);
});
