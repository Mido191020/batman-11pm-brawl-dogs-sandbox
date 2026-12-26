'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const assert = require('node:assert/strict');
let chromium;
for (const candidate of [
  process.env.PLAYWRIGHT_PATH,
  'playwright',
  'playwright-core',
  'C:/Users/HUAWEI/AppData/Local/Temp/opencode/soak-100p/node_modules/playwright-core',
  'C:/Users/HUAWEI/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
].filter(Boolean)) {
  try { ({ chromium } = require(candidate)); break; } catch (_) {}
}
if (!chromium) throw new Error('Playwright not found; install playwright or set PLAYWRIGHT_PATH');

const ROOT = path.resolve(__dirname, '..');
const SCREENSHOT_DIR = path.join(ROOT, 'logs', 'playtest-screenshots');
const TELEMETRY_PATH = path.join(ROOT, 'logs', 'playtest_telemetry.json');

function parseArgs(argv) {
  const opts = { mode: 'all', players: 4, duration: 30, workerUrl: '' };
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) opts.mode = arg.slice(7);
    else if (arg.startsWith('--players=')) opts.players = Math.max(2, Math.min(4, Number(arg.slice(10)) || 4));
    else if (arg.startsWith('--duration=')) opts.duration = Math.max(10, Number(arg.slice(11)) || 30);
    else if (arg.startsWith('--worker-url=')) opts.workerUrl = arg.slice(13);
  }
  return opts;
}

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function startStaticServer() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'));
  const mime = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'application/javascript', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    const rel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
    const full = path.join(ROOT, rel);
    if (full.startsWith(ROOT) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
      res.end(fs.readFileSync(full));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function createSimRelay() {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'index.js'), 'utf8');
  const Room = vm.runInNewContext(
    workerSrc.slice(workerSrc.indexOf('function sanitizeRoomCode'), workerSrc.indexOf('export default'))
      .replace('export class BrawlRoom', 'class BrawlRoom') + '\nBrawlRoom',
    { DurableObject: class {} }
  );
  const rooms = new Map();
  const peers = new Set();
  const timers = new Set();

  function getRoom(code) {
    if (!rooms.has(code)) {
      const r = new Room();
      const roomPeers = new Set();
      r.ctx = { getWebSockets: () => [...roomPeers] };
      rooms.set(code, { room: r, roomPeers });
    }
    return rooms.get(code);
  }

  return {
    attach(page, errors) {
      return page.routeWebSocket(/.*/, ws => {
        const m = ws.url().match(/\/room\/([A-Z0-9]{4,8})(?:\?sid=\w+)?$/i);
        const code = m ? m[1].toUpperCase() : 'TEST';
        const { room, roomPeers } = getRoom(code);
        const usedPids = new Set([...roomPeers].map(p => p.deserializeAttachment()?.pid).filter(Boolean));
        const host = !room.findByRole('host');
        const pid = !host ? (['p1', 'p2', 'p3', 'p4'].find(id => !usedPids.has(id)) || `p${roomPeers.size + 1}`) : 'p1';
        let meta = { role: host ? 'host' : 'guest', pid, code, inMatch: false };
        const peer = {
          deserializeAttachment: () => meta,
          serializeAttachment: v => { meta = v; },
          send(raw) {
            const t = setTimeout(() => {
              timers.delete(t);
              if (!roomPeers.has(peer)) return;
              try { ws.send(raw); } catch {}
            }, 6);
            timers.add(t);
          }
        };
        peers.add(peer);
        roomPeers.add(peer);
        ws.onMessage(raw => room.webSocketMessage(peer, raw).catch(e => errors.push(`ws: ${e.message}`)));
        ws.onClose(() => {
          roomPeers.delete(peer);
          peers.delete(peer);
          room.webSocketClose(peer).catch(() => {});
        });
        peer.send(JSON.stringify({ type: 'welcome', ...meta }));
        room.broadcastRoomState(code);
      });
    },
    close() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
    }
  };
}

class ReflexBot {
  constructor(page, fighterId, persona, seed) {
    this.page = page;
    this.fighterId = fighterId;
    this.persona = persona;
    this.rand = makePrng(seed);
    this.heldDir = null;
    this.actions = 0;
    this.lastPos = null;
    this.stuckMs = 0;
    this.activeInputMs = 0;
  }

  async setDir(dir) {
    if (this.heldDir === dir) return;
    if (this.heldDir) await this.page.keyboard.up(this.heldDir).catch(() => {});
    this.heldDir = dir;
    if (dir) await this.page.keyboard.down(dir).catch(() => {});
  }

  async tap(key, holdMs = 25) {
    this.actions++;
    await this.page.keyboard.down(key).catch(() => {});
    await sleep(holdMs);
    await this.page.keyboard.up(key).catch(() => {});
  }

  async releaseAll() {
    await this.setDir(null);
  }

  async step(dtMs = 50) {
    const snap = await this.page.evaluate(() => window.__BATMAN_ENGINE__.getState()).catch(() => null);
    if (!snap || snap.gameState !== 'playing' || !Array.isArray(snap.fighters)) return null;

    const me = snap.fighters.find(f => f.id === this.fighterId) || snap.fighters.find(f => f.isPlayer);
    if (!me) return snap;

    // NaN check
    if (!Number.isFinite(me.x) || !Number.isFinite(me.y) || !Number.isFinite(me.vx) || !Number.isFinite(me.vy)) {
      throw new Error(`NaN coordinate detected for ${this.fighterId}: ${JSON.stringify(me)}`);
    }

    if (!me.alive) {
      await this.setDir(null);
      this.lastPos = null;
      this.stuckMs = 0;
      return snap;
    }

    // Stuck oracle: only count when we are holding a direction or sending inputs
    if (this.lastPos && this.heldDir) {
      const dx = Math.abs(me.x - this.lastPos.x);
      const dy = Math.abs(me.y - this.lastPos.y);
      if (dx < 2 && dy < 2 && me.stunTimer <= 0) {
        this.stuckMs += dtMs;
      } else {
        this.stuckMs = 0;
      }
      if (this.stuckMs > 4000) {
        throw new Error(`Fighter ${this.fighterId} (${this.persona}) stuck > 4s at (${me.x}, ${me.y})`);
      }
    }
    this.lastPos = { x: me.x, y: me.y };

    if (me.stunTimer > 0) return snap;

    const center = (snap.arenaLeft + snap.arenaRight) / 2;
    const rivals = snap.fighters.filter(f => f.id !== me.id && f.alive);
    const nearest = rivals.sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0];

    // Priority 1: Ledge Survival
    const offLeft = me.x < snap.arenaLeft + 75;
    const offRight = me.x > snap.arenaRight - 75;
    const belowRoof = me.y > snap.arenaY - 2;
    if (offLeft || offRight || belowRoof) {
      await this.setDir(me.x < center ? 'ArrowRight' : 'ArrowLeft');
      if (me.jumpsLeft > 0 && (!me.grounded || belowRoof || this.rand() < 0.7)) {
        await this.tap('ArrowUp', 35);
      }
      if (!me.grounded && me.dashCooldown <= 0 && (offLeft || offRight)) {
        await this.tap('KeyV', 20);
      }
      return snap;
    }

    // Chaos persona: periodic 20ms quick-tap jumps & rapid reversals
    if (this.persona === 'Chaos') {
      const r = this.rand();
      if (r < 0.18 && me.jumpsLeft > 0) {
        await this.tap('ArrowUp', 20);
        return snap;
      }
      if (r < 0.28) {
        await this.setDir(this.heldDir === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft');
      }
    }

    if (!nearest) {
      await this.setDir(null);
      return snap;
    }

    const dx = nearest.x - me.x;
    const dist = Math.abs(dx);
    const toward = dx > 0 ? 'ArrowRight' : 'ArrowLeft';
    const away = dx > 0 ? 'ArrowLeft' : 'ArrowRight';

    // Priority 2: Defense
    if (dist < 90 && nearest.attackWindup > 0) {
      if (this.persona === 'Zoner' || this.rand() < 0.65) {
        await this.tap('KeyK', 25);
      } else if (me.dashCooldown <= 0) {
        await this.setDir(away);
        await this.tap('KeyV', 20);
      }
      return snap;
    }

    // Priority 3: Offense & Movement by Persona
    if (this.persona === 'Zoner') {
      if (dist < 140) await this.setDir(away);
      else if (dist > 280) await this.setDir(toward);
      else await this.setDir(null);
    } else if (this.persona === 'Survivor') {
      await this.setDir(dist > 45 ? toward : null);
      if (me.jumpsLeft > 0 && this.rand() < 0.22) {
        await this.tap('ArrowUp', 20);
        return snap;
      }
    } else {
      // Brawler / Chaos
      await this.setDir(dist > 36 ? toward : null);
    }

    if (me.surge >= 100) {
      await this.tap('KeyQ', 25);
    } else if (dist < 68) {
      await this.tap('Space', 25);
    } else if (dist >= 170 && dist <= 360) {
      await this.tap('KeyE', 25);
    } else if (this.persona === 'Brawler' && dist > 130 && me.dashCooldown <= 0 && this.rand() < 0.35) {
      await this.tap('KeyV', 20);
    } else if (me.jumpsLeft > 0 && (me.y - nearest.y > 54)) {
      await this.tap('ArrowUp', 25);
    }

    return snap;
  }
}

async function runOfflineScenario(browser, baseUrl, durationSec, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`offline pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`offline console.error: ${m.text()}`); });

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__BATMAN_ENGINE__, null, { timeout: 10000 });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-lobby.png') });

  // Start offline match
  await page.click('#btnStartGame');
  await page.waitForFunction(() => window.__BATMAN_ENGINE__.getState().gameState === 'playing', null, { timeout: 10000 });
  await sleep(1600); // wait for intro countdown

  // Desktop 25ms quick-tap jump check
  await page.keyboard.down('ArrowUp');
  await sleep(25);
  await page.keyboard.up('ArrowUp');
  let desktopPeakVy = 0;
  for (let i = 0; i < 10; i++) {
    const st = await page.evaluate(() => window.__BATMAN_ENGINE__.getState());
    const p = st.fighters.find(f => f.isPlayer);
    if (p && p.vy < desktopPeakVy) desktopPeakVy = p.vy;
    await sleep(20);
  }
  assert(desktopPeakVy <= -480, `Desktop 25ms quick-tap jump failed: peak vy=${desktopPeakVy} (expected <= -480)`);

  // Run 20 Hz Reflex Bot for durationSec
  const bot = new ReflexBot(page, 'p', 'Brawler', 101);
  const endAt = Date.now() + durationSec * 1000;
  let lastSnap = null;
  while (Date.now() < endAt) {
    lastSnap = await bot.step(50);
    if (lastSnap && lastSnap.gameState === 'gameover') break;
    await sleep(50);
  }
  await bot.releaseAll();

  const finalState = await page.evaluate(() => window.__BATMAN_ENGINE__.getState());
  await ctx.close();

  // Mobile 390x844 quick-tap #tJump check + screenshot
  const mCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block'
  });
  const mPage = await mCtx.newPage();
  mPage.on('pageerror', e => errors.push(`mobile pageerror: ${e.message}`));
  mPage.on('console', m => { if (m.type() === 'error') errors.push(`mobile console.error: ${m.text()}`); });

  await mPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await mPage.waitForFunction(() => !!window.__BATMAN_ENGINE__, null, { timeout: 10000 });
  await mPage.click('#btnStartGame');
  await mPage.waitForFunction(() => window.__BATMAN_ENGINE__.getState().gameState === 'playing', null, { timeout: 10000 });
  await sleep(1600);

  // Real touchscreen tap on #tJump
  const box = await mPage.locator('#tJump').boundingBox();
  assert(box, '#tJump boundingBox missing on 390x844');
  await mPage.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  let mobilePeakVy = 0;
  for (let i = 0; i < 10; i++) {
    const st = await mPage.evaluate(() => window.__BATMAN_ENGINE__.getState());
    const p = st.fighters.find(f => f.isPlayer);
    if (p && p.vy < mobilePeakVy) mobilePeakVy = p.vy;
    await sleep(20);
  }
  assert(mobilePeakVy <= -480, `Mobile 390x844 #tJump quick-tap failed: peak vy=${mobilePeakVy} (expected <= -480)`);
  await mPage.screenshot({ path: path.join(SCREENSHOT_DIR, '03-combat-mobile-390px.png') });
  await mCtx.close();

  return {
    desktopPeakVy,
    mobilePeakVy,
    actions: bot.actions,
    fps: {
      avgFrameMs: finalState.avgFrameMs,
      p50Ms: finalState.p50Ms,
      p95Ms: finalState.p95Ms,
      rawP95Ms: finalState.rawP95Ms,
      longFrameCount: finalState.longFrameCount,
      dprCap: finalState.dprCap
    }
  };
}

async function runOnlineScenario(browser, baseUrl, players, durationSec, workerUrl, errors) {
  const relay = workerUrl ? null : createSimRelay();
  const wsParam = workerUrl ? `&ws=${encodeURIComponent(workerUrl)}` : '&ws=ws://127.0.0.1:8787';
  const contexts = [];
  const pages = [];
  const personas = ['Brawler', 'Zoner', 'Survivor', 'Chaos'];

  try {
    // Host (p1)
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    const hostPage = await hostCtx.newPage();
    hostPage.on('pageerror', e => errors.push(`p1 pageerror: ${e.message}`));
    hostPage.on('console', m => { if (m.type() === 'error') errors.push(`p1 console.error: ${m.text()}`); });
    if (relay) await relay.attach(hostPage, errors);
    await hostPage.goto(`${baseUrl}/?room=BOT4${wsParam}`, { waitUntil: 'domcontentloaded' });
    await hostPage.waitForFunction(() => window.__BATMAN_ENGINE__?.getState().onlineRole === 'host', null, { timeout: 15000 });
    contexts.push(hostCtx);
    pages.push(hostPage);

    // Guests (p2..pN)
    for (let i = 1; i < players; i++) {
      const gCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
      const gPage = await gCtx.newPage();
      gPage.on('pageerror', e => errors.push(`p${i + 1} pageerror: ${e.message}`));
      gPage.on('console', m => { if (m.type() === 'error') errors.push(`p${i + 1} console.error: ${m.text()}`); });
      if (relay) await relay.attach(gPage, errors);
      await gPage.goto(`${baseUrl}/?room=BOT4${wsParam}`, { waitUntil: 'domcontentloaded' });
      contexts.push(gCtx);
      pages.push(gPage);
    }

    await Promise.all(pages.slice(1).map(p => p.waitForFunction(() => window.__BATMAN_ENGINE__?.getState().onlineRole === 'guest', null, { timeout: 15000 })));
    await hostPage.waitForFunction(
      () => {
        const btn = document.getElementById('btnOnlineStart');
        return !!btn && !btn.classList.contains('hidden') && !btn.disabled;
      },
      null,
      { timeout: 15000 }
    );
    await hostPage.click('#btnOnlineStart');
    await Promise.all(pages.map(p => p.waitForFunction(() => window.__BATMAN_ENGINE__.getState().gameState === 'playing', null, { timeout: 15000 })));
    await sleep(1600);

    const bots = pages.map((p, i) => new ReflexBot(p, `p${i + 1}`, personas[i], 200 + i));
    const desyncSamples = [];
    let p3Disconnected = false;
    let screenshotTaken = false;
    const startMs = Date.now();
    const endAt = startMs + durationSec * 1000;
    let lastDesyncAt = 0;

    while (Date.now() < endAt) {
      const elapsed = Date.now() - startMs;

      // Mid-match disconnect of p3 at 12s
      if (!p3Disconnected && players >= 3 && elapsed >= 12000) {
        p3Disconnected = true;
        await bots[2].releaseAll();
        await contexts[2].close().catch(() => {});
      }

      const activeBots = bots.filter((_, idx) => !(p3Disconnected && idx === 2));
      const snaps = await Promise.all(activeBots.map(b => b.step(50)));

      if (!screenshotTaken && elapsed >= 4000) {
        screenshotTaken = true;
        await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, '02-combat-4p-desktop.png') });
      }

      if (Date.now() - lastDesyncAt >= 500 && snaps[0]?.fighters) {
        lastDesyncAt = Date.now();
        const hostFighters = snaps[0].fighters;
        for (let bi = 1; bi < activeBots.length; bi++) {
          const gSnap = snaps[bi];
          if (!gSnap?.fighters) continue;
          const id = activeBots[bi].fighterId;
          const hf = hostFighters.find(f => f.id === id);
          const gf = gSnap.fighters.find(f => f.id === id);
          if (hf && gf) {
            desyncSamples.push(Math.hypot(hf.x - gf.x, hf.y - gf.y));
          }
        }
      }

      if (snaps[0]?.gameState === 'gameover') break;
      await sleep(50);
    }

    await Promise.all(bots.map((b, idx) => (p3Disconnected && idx === 2) ? Promise.resolve() : b.releaseAll()));

    const hostFinal = await hostPage.evaluate(() => window.__BATMAN_ENGINE__.getState());
    if (hostFinal.gameState === 'gameover') {
      await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, '04-end-overlay.png') });
    } else {
      await hostPage.screenshot({ path: path.join(SCREENSHOT_DIR, '04-end-overlay.png') });
    }

    return {
      players,
      p3Disconnected,
      disconnectRecovered: p3Disconnected && hostFinal.totalFixedTicks > 0,
      desyncMedianPx: percentile(desyncSamples, 50),
      desyncP95Px: percentile(desyncSamples, 95),
      desyncSamplesCount: desyncSamples.length,
      fps: {
        avgFrameMs: hostFinal.avgFrameMs,
        p50Ms: hostFinal.p50Ms,
        p95Ms: hostFinal.p95Ms,
        rawP95Ms: hostFinal.rawP95Ms,
        longFrameCount: hostFinal.longFrameCount,
        dprCap: hostFinal.dprCap
      },
      actionsByBot: bots.map(b => b.actions)
    };
  } finally {
    await Promise.all(contexts.map(c => c.close().catch(() => {})));
    if (relay) relay.close();
  }
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-background-networking', '--mute-audio']
  });
  const errors = [];
  const report = {
    timestamp: new Date().toISOString(),
    opts,
    offline: null,
    online: null,
    errors
  };

  try {
    if (opts.mode === 'offline' || opts.mode === 'all') {
      report.offline = await runOfflineScenario(browser, baseUrl, opts.duration, errors);
    }
    if (opts.mode === 'online' || opts.mode === 'all') {
      report.online = await runOnlineScenario(browser, baseUrl, opts.players, opts.duration, opts.workerUrl, errors);
    }
    fs.writeFileSync(TELEMETRY_PATH, JSON.stringify(report, null, 2));
    assert.equal(errors.length, 0, `Errors detected: ${errors.join(' | ')}`);
    console.log('PLAYTEST_BOTS_PASS', JSON.stringify({
      offline: report.offline ? { desktopPeakVy: report.offline.desktopPeakVy, mobilePeakVy: report.offline.mobilePeakVy, p95Ms: report.offline.fps.p95Ms } : null,
      online: report.online ? { desyncMedianPx: report.online.desyncMedianPx, desyncP95Px: report.online.desyncP95Px, p95Ms: report.online.fps.p95Ms, disconnectRecovered: report.online.disconnectRecovered } : null
    }));
  } finally {
    if (errors.length) console.error('COLLECTED_ERRORS:', errors);
    await browser.close().catch(() => {});
    server.close();
  }
})().catch(err => {
  console.error('PLAYTEST_BOTS_FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
