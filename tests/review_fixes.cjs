'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const workerSrc = fs.readFileSync('worker/src/index.js', 'utf8');
const swSrc = fs.readFileSync('sw.js', 'utf8');

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function ${name}`);
  let depth = 0;
  let began = false;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') {
      depth++;
      began = true;
    } else if (src[i] === '}') {
      depth--;
      if (began && depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

// 1. buffer.cut decay + cutWindow + Host remoteBuffer.cut + guestInputHistory.cut
const tickInputBuffer = vm.runInNewContext(`(${extractFunction(html, 'tickInputBuffer')})`);
const buf = { jump: 0.13, punch: 0, parry: 0, batarang: 0, surge: 0, dash: 0, cut: 0.13 };
tickInputBuffer(buf, 0.05);
assert(Math.abs(buf.cut - 0.08) < 1e-9, `expected cut to decay to 0.08, got ${buf.cut}`);
tickInputBuffer(buf, 0.2);
assert.equal(buf.cut, 0, 'cut must clamp to 0');

assert.match(html, /const cutWindow = onlineMode \? 0\.13 : INPUT_BUFFER_WINDOW;/);
assert.match(html, /if \(onlineMode && onlineRole === 'guest'\) inputBuffer\.cut = cutWindow;/);
assert.match(html, /if \(inputBuffer\.jump > 0\) inputBuffer\.cut = cutWindow;/);
assert.match(html, /if \(msg\.cut\) remoteBuffer\.cut = 0\.13;/);
assert.match(html, /guestInputHistory\.push\(\{[^}]*\bcut:\s*inputPayload\.cut\b[^}]*\}\)/);

// 2. Touch reset hooks & lostpointercapture guards
assert.match(html, /const touchResetHooks = \[\];/);
assert.match(html, /function resetInputs\(\)\s*\{[\s\S]{0,160}for \(let i = 0; i < touchResetHooks\.length; i\+\+\) touchResetHooks\[i\]\(\);/);
assert.equal(
  (html.match(/zone\.addEventListener\('lostpointercapture',/g) || []).length,
  2,
  'both sliding d-pad and virtual analog must handle lostpointercapture'
);
assert.match(html, /zone\.addEventListener\('lostpointercapture', endSlide\);/);
assert.match(html, /zone\.addEventListener\('lostpointercapture', endStick\);/);
assert.match(html, /touchResetHooks\.push\(\(\) => \{\s*if \(activePtr === null\) return;/);
assert.match(html, /touchResetHooks\.push\(resetAnalog\);/);

// 3. Worker excludes disconnected ghost sockets from capacity & host assignment
class FakeWebSocket {
  constructor(meta = null) {
    this._meta = meta ? { ...meta } : null;
    this.messages = [];
    this.closed = null;
  }
  accept() {}
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close(code, reason) { this.closed = { code, reason }; }
  deserializeAttachment() { return this._meta ? { ...this._meta } : null; }
  serializeAttachment(value) { this._meta = { ...value }; }
}
class FakeResponse {
  constructor(body, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.webSocket = init.webSocket;
  }
}
const roomCode = workerSrc
  .slice(workerSrc.indexOf('function sanitizeRoomCode'), workerSrc.indexOf('export default'))
  .replace('export class', 'class');
const BrawlRoom = vm.runInNewContext(`${roomCode}\nBrawlRoom`, {
  DurableObject: class {},
  URL,
  Response: FakeResponse,
  WebSocketPair: class {
    constructor() {
      this[0] = new FakeWebSocket();
      this[1] = new FakeWebSocket();
      return [this[0], this[1]];
    }
  }
});

async function checkWorker() {
  const room = new BrawlRoom();
  const sockets = [
    new FakeWebSocket({ pid: 'p1', role: 'host', code: 'TEST', disconnected: true }),
    new FakeWebSocket({ pid: 'p2', role: 'guest', code: 'TEST' })
  ];
  room.ctx = {
    getWebSockets: () => sockets,
    acceptWebSocket: (ws) => sockets.push(ws)
  };
  const req = {
    url: 'https://example.test/room/TEST',
    headers: { get: (k) => (k.toLowerCase() === 'upgrade' ? 'websocket' : null) }
  };
  const res = await room.fetch(req);
  assert.equal(res.status, 101);
  const newServer = sockets[2];
  assert.equal(newServer.closed, null, 'ghost socket must not cause Room is full');
  const welcome = newServer.messages.find(m => m.type === 'welcome');
  assert(welcome, 'joining socket should receive welcome');
  assert.equal(welcome.role, 'host', 'disconnected host must not block host reassignment');
}

// 4. sw.js activate cleans all non-current caches (and falls back when caches.keys is absent)
async function checkSw() {
  const cacheMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
  const curCache = cacheMatch ? cacheMatch[1] : 'batman-11pm-v2';
  const allKeys = ['batman-11pm-v1', 'batman-11pm-v2', 'batman-11pm-old'];
  const expectedDynamic = allKeys.filter((k) => k !== curCache).sort();
  const runActivate = async (withKeys) => {
    const handlers = {};
    const deleted = [];
    let claimed = false;
    const caches = {
      async open() { return { async addAll() {}, async put() {}, async match() {} }; },
      async delete(k) { deleted.push(k); }
    };
    if (withKeys) {
      caches.keys = async () => ['batman-11pm-v1', 'batman-11pm-v2', 'batman-11pm-old'];
    }
    vm.runInNewContext(swSrc, {
      URL,
      Request: class {},
      Response: class {},
      self: {
        registration: { scope: 'https://example.test/brawl/' },
        addEventListener(name, fn) { handlers[name] = fn; },
        skipWaiting() {},
        clients: { claim() { claimed = true; } }
      },
      caches,
      fetch: async () => { throw new Error('unused'); }
    });
    let pending;
    handlers.activate({ waitUntil(p) { pending = p; } });
    await pending;
    return { deleted, claimed };
  };

  const dynamic = await runActivate(true);
  assert(dynamic.claimed);
  assert.deepEqual(dynamic.deleted.sort(), expectedDynamic);

  const fallback = await runActivate(false);
  assert(fallback.claimed);
  assert.deepEqual(fallback.deleted, ['batman-11pm-v1']);
}

// 5. Speech bubble must explicitly center text (independent of cached nameplate rendering)
assert.match(html, /if \(f\.speechTimer > 0 && f\.speechText\) \{[\s\S]{0,220}ctx\.textAlign = 'center';/);

// 6. Blank player name follows equipped suit instead of hardcoding 'Vigilante'
const getDefaultSuitName = vm.runInNewContext(`(${extractFunction(html, 'getDefaultSuitName')})`, { getEquippedCostume: () => ({ id: 'vigilante', name: 'Night Vigilante' }) });
assert.equal(getDefaultSuitName({ id: 'catwoman', name: 'Catwoman Midnight Rose' }), 'Catwoman');
assert.equal(getDefaultSuitName({ id: 'batwoman', name: 'Batwoman · Crimson Knight' }), 'Batwoman');
assert.equal(getDefaultSuitName({ id: 'batgirl', name: 'Batgirl Violet Knight' }), 'Batgirl');
assert.equal(getDefaultSuitName({ id: 'cyber', name: 'Cyber Knight' }), 'Cyber Knight');
assert.equal(getDefaultSuitName({ id: 'dark89', name: '1989 Dark Knight' }), 'Dark Knight');
assert.equal(getDefaultSuitName({ id: 'rose_shadow', name: 'Rose Vigilante' }), 'Rose Vigilante');
assert.equal(getDefaultSuitName({ id: 'vigilante', name: 'Night Vigilante' }), 'Vigilante');
assert.equal((html.match(/\|\| 'Vigilante';/g) || []).length, 1, 'only getDefaultSuitName should hold the fallback literal');

// 7. HUD fighter card gives full room on sm+ viewports for 'Rose Vigilante' & truncates cleanly inside flex
assert.match(html, /@media \(min-width:640px\)\{\.sm\\:max-w-\\\[104px\\\]\{max-width:104px\}\}/);
assert.match(html, /max-w-\[66px\] sm:max-w-\[104px\] min-w-0/);
assert.match(html, /nameSpan\.className = 'truncate min-w-0';/);

// 8. Dark-Gotham Noir soundtrack: separate BGM/SFX buses, no harsh sawtooth/5800Hz/1.059 jump
assert.match(html, /let bgmGain = null;/);
assert.match(html, /let sfxGain = null;/);
assert.match(html, /function scheduleNoirBeat\(/);
assert.match(html, /id="btnMusicLobby"/);
assert.match(html, /function toggleMusic\(/);
assert(!html.includes("osc.type = 'sawtooth'"), 'BGM must not use harsh sawtooth bass');
assert(!html.includes('1.059'), 'BGM must not jump pitch by a semitone in final 15s');
assert(!html.includes('5800'), 'BGM must not use piercing 5800Hz hi-hats');

// 9. Cold-start & match-transition frames skip rawFrameRing sampling (no false perfLowMode trigger)
assert.match(html, /let skipNextRawFrameSample = true;/);
assert.match(html, /function resumeGame\(\) \{[\s\S]{0,260}skipNextRawFrameSample = true;/);
assert.match(html, /function startMatch\([^)]*\) \{\s*skipNextRawFrameSample = true;/);
assert.match(html, /function startOnlineMatch\([^)]*\) \{\s*skipNextRawFrameSample = true;/);

// 10. BGM review fixes: smooth pad ramp, true sub-octave bass swell, toggleMusic unmute+ensureAudio, no duplicate rainGain write
assert.match(html, /g\.gain\.linearRampToValueAtTime\(peak \* 0\.88, when \+ chordDur - 0\.9\);/);
assert.match(html, /bo\.frequency\.setValueAtTime\(Math\.max\(38, root\), when\);/);
assert.match(html, /function toggleMusic\(\) \{[\s\S]{0,220}if \(profile\.muted\) \{[\s\S]{0,100}profile\.muted = false;[\s\S]{0,100}profile\.musicEnabled = true;[\s\S]{0,140}if \(profile\.musicEnabled\) ensureAudio\(\);/);
assert.match(html, /function setAmbienceMuted\(\) \{\s*if \(!audioCtx\) return;\s*syncAudioGains\(\);\s*\}/);

(async () => {
  await checkWorker();
  await checkSw();
  console.log('PASS review fixes: cut decay/history, touch reset hooks, ghost socket filter, dynamic SW cleanup');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
