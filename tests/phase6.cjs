// Run from the repo root with Playwright on NODE_PATH and local Chrome installed.
const { chromium } = require('playwright');
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, label, timeout = 30000) {
  const end = Date.now() + timeout;
  while (!await predicate()) {
    if(errors.length) throw Error(errors[0]);
    assert(Date.now() < end, 'Timeout waiting for ' + label);
    await sleep(20);
  }
}

// Exercise the actual BrawlRoom message, promotion and disconnect handlers.
// Only the Cloudflare upgrade and attachment storage are simulated.
const worker = fs.readFileSync('worker/src/index.js', 'utf8');
const Room = vm.runInNewContext(worker.slice(worker.indexOf('function sanitizeRoomCode'), worker.indexOf('export default'))
  .replace('export class BrawlRoom', 'class BrawlRoom') + '\nBrawlRoom', { DurableObject: class {} });
const room = new Room();
const peers = new Set(), errors = [], timers = new Set();
room.ctx = { getWebSockets: () => [...peers] };
let delay = 0, stallUntil = 0, states = 0, highest = 0, cuts = 0, requests = 0;
function connect(ws) {
  assert.match(ws.url(), /^ws:\/\/127\.0\.0\.1:8787\/room\/TEST(\?sid=\w+)?$/);
  const host = !room.findByRole('host');
  let meta = { role: host ? 'host' : 'guest', pid: host ? 'p1' : 'p2', code: 'TEST', inMatch: false };
  let lastDelivery = 0;
  const peer = {
    deserializeAttachment: () => meta,
    serializeAttachment: value => { meta = value; },
    send(raw) {
      const msg = JSON.parse(raw);
      // One ordered queue per receiver, including messages held during a stall.
      lastDelivery = Math.max(lastDelivery, stallUntil, Date.now() + delay);
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!peers.has(peer)) return;
        if (msg.type === 'state') states++;
        if (msg.type === 'input') {
          highest = Math.max(highest, msg.seq);
          if (msg.cut) cuts++;
        }
        if (msg.kind === 'rematch_req') requests++;
        ws.send(raw);
      }, Math.max(0, lastDelivery - Date.now()));
      timers.add(timer);
    }
  };
  peers.add(peer);
  ws.onMessage(raw => room.webSocketMessage(peer, raw).catch(e => errors.push(e.message)));
  ws.onClose(() => { peers.delete(peer); room.webSocketClose(peer).catch(e => errors.push(e.message)); });
  peer.send(JSON.stringify({type:'welcome', ...meta}));
  room.broadcastRoomState('TEST');
}

const original = fs.readFileSync('index.html', 'utf8');
const html = original.replace('window.__BATMAN_ENGINE__ = {', `
  window.fixture = {
    signature: () => lastSentInputSig,
    end: () => finishMatch(fighters[0], 'Local test'),
    snapshot: () => ({
      intro: introTimer, held: remoteKeys.left, down: remoteKeys.down,
      pending: Object.values(remoteBuffer).some(Boolean),
      vy: fighters[1]?.vy, x: fighters[1]?.x, grounded: fighters[1]?.grounded
    })
  };
  window.__BATMAN_ENGINE__ = {`);
const browsers = [];
async function open() {
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
  browsers.push(browser);
  const p = await browser.newPage({viewport:{width:960,height:540},serviceWorkers:'block'});
  p.on('pageerror', e => errors.push(e.message));
  await p.route('**/*', r => r.request().isNavigationRequest()
    ? r.fulfill({body:html,contentType:'text/html; charset=utf-8'}) : r.abort());
  await p.routeWebSocket(/.*/, connect);
  await p.goto('http://127.0.0.1/?room=TEST&ws=ws://127.0.0.1:8787');
  return p;
}
const state = p => p.evaluate(() => window.__BATMAN_ENGINE__.getState());
const snapshot = p => p.evaluate(() => window.fixture.snapshot());
const click = (p,id) => p.evaluate(id => document.getElementById(id).click(), id);
async function run() {
  const h = await open();
  await until(async () => (await state(h)).onlineRole === 'host', 'host');
  const g = await open();
  await until(async () => await h.evaluate(() => window.__BATMAN_ENGINE__.getState().onlineRole === 'host' && !document.getElementById('btnOnlineStart').disabled), 'second player');
  await click(h,'btnOnlineStart');
  await until(async () => states > 2 && (await snapshot(g)).intro <= 0, 'live snapshots');
  assert.equal((await state(g)).onlineRole, 'guest');
  for (delay of [80,150]) {
    const before = highest, count = states;
    stallUntil = Date.now() + 400;
    await g.keyboard.down('ArrowLeft');
    await sleep(105);
    await g.keyboard.up('ArrowLeft');
    await until(async () => highest > before && states > count + 2 &&
      (await state(g)).guestAckSeq >= highest && !(await snapshot(h)).held, 'ack and release after stall');
    const recoveryMs = Date.now() - stallUntil;
    console.log({oneWayMs:delay, recoveryMs, highest, deliveredStates:states-count});
    assert(recoveryMs >= 0 && recoveryMs < 1000, 'recovery after stall must be under 1s');
  }
  delay = 80;
  await g.keyboard.down('ArrowUp');
  await until(async () => (await snapshot(g)).vy < -210, 'predicted jump');
  await g.keyboard.up('ArrowUp');
  await until(() => cuts === 1, 'single jump release on the wire', 3000);
  await until(async () => (await snapshot(h)).grounded && (await snapshot(g)).grounded, 'landing');
  for (const event of ['blur','visibilitychange']) {
    await g.keyboard.down('ArrowDown');
    await until(async () => (await snapshot(h)).down, 'movement before ' + event);
    const neutral = await g.evaluate(event => {
      if (event === 'blur') window.dispatchEvent(new Event(event));
      else {
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event(event));
        delete document.hidden;
        document.dispatchEvent(new Event(event));
      }
      return window.fixture.signature();
    },event);
    assert.equal(neutral,'000','release must happen before another frame');
    await until(async () => !(await snapshot(h)).down, 'host released after ' + event);
    await g.keyboard.up('ArrowDown');
  }
  console.log('PASS immediate focus release and host neutral state');
  await g.keyboard.down('ArrowLeft');
  await until(async () => (await snapshot(h)).held, 'held direction before match end');
  await h.evaluate(() => window.fixture.end());
  await until(async () => (await state(g)).gameState === 'gameover', 'guest game over');
  await g.keyboard.up('ArrowLeft');
  await click(g,'btnPlayAgain');
  await until(() => requests === 1, 'guest rematch request');
  await click(h,'btnPlayAgain');
  await until(async () => (await state(h)).gameState === 'playing' && (await state(g)).gameState === 'playing', 'rematch');
  const fresh = await snapshot(h);
  assert.equal(fresh.held, false, 'held key leaked into rematch');
  assert.equal(fresh.pending, false, 'buffer leaked into rematch');
  assert.equal(fresh.x,700);
  await click(h,'btnOnlineLeave');
  await until(async () => {
    const next = await state(g);
    // The guest leaves the dead match and reconnects to the same room. With
    // the sole original host gone, the remaining player becomes the new host.
    return next.gameState === 'lobby' && !next.onlineMode && next.onlineRole === 'host' && next.onlineRoomCode === 'TEST';
  }, 'mid-match host left and guest rejoined as host');
  const recovered = await snapshot(g);
  assert.equal(recovered.held, false, 'held input leaked after host disconnected');
  assert.equal(recovered.pending, false, 'buffer leaked after host disconnected');
  assert.deepEqual(errors,[]);
  console.log('PASS jump cut, rematch, disconnect, no page errors');
}
run().catch(e => {console.error(e); process.exitCode=1;}).finally(async () => {
  await Promise.all(browsers.map(b => b.close()));
  for (const timer of timers) clearTimeout(timer);
});
