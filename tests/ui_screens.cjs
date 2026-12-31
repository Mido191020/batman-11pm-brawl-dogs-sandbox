'use strict';

/**
 * Opens every screen at five sizes and checks what a player needs from it:
 * buttons big enough for a thumb, text big enough to read, nothing cut off,
 * no button half outside the screen or under another one,
 * and in an online room the title, Close and Start all on screen without scrolling.
 * The room is a stand-in inside the page. No network is used.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
  .replace('window.__BATMAN_ENGINE__ = {', "window.testUi = {win() { finishMatch(fighters[0], 'Last one standing'); }, semi() { for (const f of fighters.slice(1)) { f.alive = false; f.stocks = 0; } checkMatchEnd(); }}; window.__BATMAN_ENGINE__ = {");
const SIZES = [[1280, 720, false], [844, 390, true], [667, 375, true], [390, 844, true], [375, 667, true], [360, 640, true]];

function fakeRoom() {
  window.WebSocket = class {
    constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen(); }, 5); }
    say(msg) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(msg) }), 5); }
    send(raw) {
      if (JSON.parse(raw).type !== 'join') return;
      this.say({ type: 'welcome', pid: 'p1', role: 'host', code: 'ABCD' });
      this.say({ type: 'room_state', players: ['Mido', 'Malak', 'Omar', 'Salma'].map((name, i) => ({ pid: `p${i + 1}`, role: i ? 'guest' : 'host', name, suit: ['vigilante', 'catwoman', 'cyber', 'rose_shadow'][i] })) });
    }
    close() { this.readyState = 3; }
  };
}

function inspect() {
  const shown = el => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    // The clock and the fighter cards let clicks through to the game, so nothing can be hit there.
    if (getComputedStyle(el).pointerEvents === 'none') return document.querySelectorAll('.layer:not(.hidden)').length === 0;
    const hit = document.elementFromPoint(x, y);
    return !!hit && (el.contains(hit) || hit.contains(el));
  };
  const small = [...document.querySelectorAll('button, input')].filter(shown).filter(el => {
    const r = el.getBoundingClientRect();
    return Math.min(r.width, r.height) < 40;
  }).map(el => el.id || el.textContent.trim());
  const tiny = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || /SCRIPT|STYLE/.test(el.tagName) || !shown(el)) continue;
    if (parseFloat(getComputedStyle(el).fontSize) < 12) tiny.push(walk.currentNode.data.trim().slice(0, 24));
  }
  const cut = [...document.querySelectorAll('.sheet, .card')].filter(el => el.checkVisibility()).filter(el => {
    const r = el.getBoundingClientRect();
    return r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
  }).map(el => el.id || el.className);
  return { small, tiny, cut, wide: document.documentElement.scrollWidth - innerWidth };
}

// A phone held sideways is only 375 to 390 high. Every button that does not scroll must be
// whole on the screen, and no two may share a spot. The thumb buttons are round, so for them the circle counts.
function inspectLayout() {
  const top = [...document.querySelectorAll('.layer:not(.hidden)')].pop();
  const scrolls = el => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return true;
    }
    return false;
  };
  const items = [...document.querySelectorAll('button, input, a[href], select')]
    .filter(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && getComputedStyle(el).pointerEvents !== 'none')
    .filter(el => (!top || top.contains(el)) && !scrolls(el))
    .map(el => ({ el, r: el.getBoundingClientRect(), name: el.id || el.getAttribute('aria-label') || el.textContent.trim().slice(0, 20), round: parseFloat(getComputedStyle(el).borderRadius) >= el.offsetWidth / 2 || getComputedStyle(el).borderRadius === '50%' }))
    .filter(({ r }) => r.width >= 2 && r.height >= 2);
  const clipped = items.filter(({ r }) => r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5).map(x => x.name);
  const overlapping = [];
  items.forEach((a, i) => items.slice(i + 1).forEach(b => {
    if (a.el.contains(b.el) || b.el.contains(a.el)) return;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w <= 1 || h <= 1) return;
    const gap = Math.hypot((a.r.left + a.r.right - b.r.left - b.r.right) / 2, (a.r.top + a.r.bottom - b.r.top - b.r.bottom) / 2);
    if (a.round && b.round && gap >= (a.r.width + b.r.width) / 2) return;
    overlapping.push(`${a.name} / ${b.name}`);
  }));
  return { buttons: items.length > 0, clipped, overlapping };
}

async function check(browser, width, height, touch) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.request().url() === 'https://ui.invalid/?debug=1'
    ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
  await page.addInitScript(fakeRoom);
  await page.goto('https://ui.invalid/?debug=1');
  const click = sel => page.evaluate(s => document.querySelector(s).click(), sel);
  const look = async name => {
    // CSS entrance transitions can end later than a fixed sleep on a slow
    // browser. Wait for visible panels to settle, never for the assertions to pass.
    await page.evaluate(async () => {
      const deadline = performance.now() + 2500;
      let last = '', stableSince = performance.now();
      for (;;) {
        await new Promise(requestAnimationFrame);
        const panels = [...document.querySelectorAll('.sheet, .card, .layer')].filter(el => el.checkVisibility());
        const signature = JSON.stringify(panels.map(el => {
          const r = el.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10));
        }));
        const animating = panels.some(el => el.getAnimations().some(a =>
          (a.playState === 'running' || a.playState === 'pending') &&
          Number.isFinite(a.effect?.getComputedTiming().endTime)));
        const now = performance.now();
        if (signature !== last || animating) { last = signature; stableSince = now; }
        if (!animating && now - stableSince >= 120) break;
        if (now >= deadline) throw new Error('UI panel layout did not settle');
      }
    });
    assert.deepEqual(await page.evaluate(inspect), { small: [], tiny: [], cut: [], wide: 0 }, `${name} at ${width}x${height}`);
    assert.deepEqual(await page.evaluate(inspectLayout), { buttons: true, clipped: [], overlapping: [] }, `${name} at ${width}x${height}`);
  };
  const inView = async (name, selectors) => {
    const missing = await page.evaluate(list => list.filter(sel => {
      const el = document.querySelector(sel), r = el.getBoundingClientRect();
      if (r.width < 2 || r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) return true;
      return getComputedStyle(el).pointerEvents !== 'none' && !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), selectors);
    assert.deepEqual(missing, [], `${name} at ${width}x${height}: must be on screen without scrolling`);
  };

  await look('lobby');
  await inView('lobby', ['#btnStartGame', '#btnOnlineOpen', '#btnStoryOpen', '#dockSuits', '#dockHelp', '#btnSettings', '#playerNameInput']);
  for (const opener of ['#dockSuits', '#dockRivals', '#dockMissions', '#dockHelp', '#btnSettings', '#btnMatchSetup']) {
    if (!await page.locator(opener).isVisible()) continue;
    await click(opener);
    await look(opener);
    await inView(opener, ['#btnCloseSheet']);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#sheetBackdrop').isVisible(), false, 'Esc must close the sheet');
  }
  await click('#btnStoryOpen');
  await look('story');
  await click('#btnStoryClose');

  await click('#btnOnlineOpen');
  await look('online');
  assert.equal(await page.locator('#btnOnlineJoin').isDisabled(), true, 'Join must wait for a code');
  await page.fill('#onlineCodeInput', 'ab12');
  assert.equal(await page.locator('#btnOnlineJoin').isDisabled(), false, 'four characters are enough to join');
  await click('#btnOnlineCreate');
  await page.waitForFunction(() => /Start · 4 players/.test(document.querySelector('#btnOnlineStart').textContent));
  await look('room');
  await inView('room', ['#onlineTitle', '#btnOnlineClose', '#onlineCodeDisplay', '#btnOnlineCopy', '#btnOnlineStart', '#btnOnlineLeave']);
  await click('#btnOnlineClose');
  assert.match(await page.locator('#onlineOpenNote').innerText(), /In room ABCD · 4 players/, 'the lobby must say you are still in a room');
  await click('#btnOnlineOpen');
  await click('#btnOnlineLeave');
  await click('#btnOnlineClose');

  await click('#btnStartGame');
  await page.waitForTimeout(1500);
  await look('match');
  await inView('match', ['#btnPause', '#hudTimer', '.hud-card.me']);
  await click('#btnPause');
  await look('pause');
  await inView('pause', ['#btnResume', '#btnPauseExit']);
  await click('#btnResume');
  await page.evaluate(() => window.testUi.semi());
  await look('final');
  await inView('final', ['#btnStartFinal']);
  await click('#btnStartFinal');
  await page.waitForSelector('#coach:not(.hidden)');
  const covered = await page.evaluate(() => {
    const box = id => document.getElementById(id).getBoundingClientRect();
    const pause = box('btnPause');
    return ['eventBannerText', 'coach', 'hudTimer'].filter(id => {
      const r = box(id);
      return r.width && r.left < pause.right && r.right > pause.left && r.top < pause.bottom && r.bottom > pause.top;
    });
  });
  assert.deepEqual(covered, [], `final match at ${width}x${height}: nothing may lie on the Pause button`);
  await page.evaluate(() => window.testUi.win());
  await look('result');
  await inView('result', ['#endResult', '#btnPlayAgain', '#btnEndToLobby', '#btnEndGoal']);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS every screen at ${width}x${height}`);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-background-networking'] });
  try {
    for (let i = 0; i < SIZES.length; i += 2) await Promise.all(SIZES.slice(i, i + 2).map(size => check(browser, ...size)));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
