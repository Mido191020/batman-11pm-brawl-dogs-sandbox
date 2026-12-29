'use strict';

/**
 * Black-silhouette test. In rain, at night and on a phone, a player knows a suit by its outline.
 * Draws the nine real suits in a real browser, idle, running and striking, and compares the outlines.
 * Two suits may share at most 85% of their combined area (before 2026-12-29 the worst pair shared 92%).
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const MOST_ALIKE = 0.85;
const html = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'index.html'), 'utf8')
  .replace('window.__BATMAN_ENGINE__ = {', 'window.runInGame = code => eval(code); window.__BATMAN_ENGINE__ = {');

function outlines() {
  cancelAnimationFrame(rafId);
  updateAI = () => {};
  selectedMode = 'tournament';
  const S = 2, W = 160 * S, H = 110 * S;
  const pose = (costume, name) => {
    startMatch(1);
    introTimer = 0;
    const f = createFighter({ id: 'p', name: '', isPlayer: false, costume, x: 400, facing: 1, stocks: 2 });
    fighters = [f];
    f.invulnTimer = 0;
    f.grounded = true;
    f.y = f.prevY = ARENA_Y;
    if (name === 'run') Object.assign(f, { vx: 300, animPhase: 1.2 });
    if (name === 'strike') Object.assign(f, { attackTimer: 0.1 });
    return f;
  };
  // One picture on white and one on black: what stays the same is the fighter.
  const shot = (f, back) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(S, 0, 0, S, 80 * S - f.x * S, 96 * S - f.y * S);
    const ellipse = ctx.ellipse;
    ctx.ellipse = function (x, y, ...rest) { if (x !== 0 || y < 0) ellipse.call(ctx, x, y, ...rest); }; // no floor shadow, no floor ring
    drawFighter(f, 0, 1, S);
    delete ctx.ellipse;
    ctx.restore();
    return ctx.getImageData(0, 0, W, H).data;
  };
  const result = {};
  for (const costume of COSTUMES) for (const name of ['idle', 'run', 'strike']) {
    const f = pose(costume, name), light = shot(f, '#fff'), dark = shot(f, '#000');
    result[`${name}:${costume.id}`] = Array.from({ length: W * H }, (_, i) => light[i * 4 + 1] - dark[i * 4 + 1] < 128 ? 1 : 0);
  }
  return result;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-background-networking'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url() === 'https://suits.invalid/?debug=1'
      ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await page.goto('https://suits.invalid/?debug=1');
    const shapes = await page.evaluate(code => window.runInGame(`(${code})()`), outlines.toString());
    assert.deepEqual(errors, []);
    const names = Object.keys(shapes);
    assert.equal(names.length, 27);
    for (const pose of ['idle', 'run', 'strike']) {
      const suits = names.filter(n => n.startsWith(`${pose}:`));
      let worst = { shared: 0 };
      suits.forEach((a, i) => suits.slice(i + 1).forEach(b => {
        let both = 0, either = 0;
        shapes[a].forEach((v, k) => { both += v & shapes[b][k]; either += v | shapes[b][k]; });
        assert(either > 3000, `${a} and ${b} must be on the picture`);
        if (both / either > worst.shared) worst = { shared: both / either, pair: `${a.split(':')[1]} and ${b.split(':')[1]}` };
      }));
      assert(worst.shared <= MOST_ALIKE, `${pose}: ${worst.pair} share ${(worst.shared * 100).toFixed(1)}% of their outline`);
      console.log(`PASS ${pose}: the two most alike are ${worst.pair}, ${(worst.shared * 100).toFixed(1)}% shared`);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
