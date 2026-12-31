const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

// Keep state inspection confined to this intercepted copy of the game.
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
  .replace('window.__BATMAN_ENGINE__ = {', 'window.testTouch = {keys, inputBuffer, setOnline(value) { onlineMode = value; }}; window.__BATMAN_ENGINE__ = {');

async function check(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true,
    deviceScaleFactor: 2, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.request().url() === 'https://phase7.invalid/?debug=1'
    ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
  await page.addInitScript(() => {
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
      if (text === 'TouchQA' && this.canvas.id === 'gameCanvas') {
        const m = this.getTransform();
        window.labelPx = parseFloat(this.font.match(/[\d.]+px/)[0]) *
          Math.hypot(m.a, m.b) * this.canvas.clientWidth / this.canvas.width;
      }
      return fill.call(this, text, ...args);
    };
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
      if (image && image.__labelMeta && image.__labelMeta.text === 'TouchQA' && this.canvas.id === 'gameCanvas') {
        const m = this.getTransform();
        window.labelPx = image.__labelMeta.fontSize * Math.hypot(m.a, m.b) * this.canvas.clientWidth / this.canvas.width;
      }
      return draw.call(this, image, ...args);
    };
  });
  await page.goto('https://phase7.invalid/?debug=1');
  async function bounds() {
    const clipped = await page.evaluate(() => {
      const issues = [];
      if (document.documentElement.scrollWidth > innerWidth) issues.push('overflow');
      for (const el of document.querySelectorAll('button, input, [role=button], #analogZone')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !el.checkVisibility({opacityProperty: true, visibilityProperty: true})) continue;
        if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)
          issues.push(el.id || el.textContent.trim());
        if (el.classList.contains('touch-btn') && Math.min(r.width, r.height) < 44) issues.push(el.id + ' small');
      }
      return issues;
    });
    assert.deepEqual(clipped, [], width + 'px controls');
  }
  await bounds();
  await page.fill('#playerNameInput', 'TouchQA');
  await page.tap('#btnStartGame');
  await page.waitForFunction(() => window.labelPx > 0);
  await bounds();
  const px = await page.evaluate(() => window.labelPx);
  console.log(width, height, 'name CSS px', px.toFixed(2));
  // Online matches keep running, so pauseGame alone cannot release a swallowed pointerup.
  async function focusRecovery(zoneId) {
    const results = await page.evaluate(id => {
      const {keys, inputBuffer, setOnline} = window.testTouch;
      const zone = document.getElementById(id);
      const jump = document.getElementById('tJump');
      const r = zone.getBoundingClientRect();
      const send = (el, type, pointerId, dx = 0) => el.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType: 'touch', pointerId, clientX: r.x + r.width/2 + dx, clientY: r.y + r.height/2
      }));
      setOnline(true);
      try {
        return ['blur', 'hidden'].map(reason => {
          send(zone, 'pointerdown', 31, 0);
          send(zone, 'pointermove', 31, 40);
          send(jump, 'pointerdown', 32);
          const held = keys.right && inputBuffer.jump > 0;
          if (reason === 'blur') window.dispatchEvent(new Event('blur'));
          else {
            Object.defineProperty(document, 'hidden', {configurable:true, value:true});
            document.dispatchEvent(new Event('visibilitychange'));
            delete document.hidden;
            document.dispatchEvent(new Event('visibilitychange'));
          }
          const cleared = !keys.left && !keys.right && !keys.down && !inputBuffer.jump && !jump.classList.contains('pressed');
          send(zone, 'pointerdown', 33);
          send(zone, 'pointermove', 33, -40);
          send(jump, 'pointerdown', 34);
          // Late capture notifications from the old fingers must not cancel the new gesture.
          send(zone, 'lostpointercapture', 31);
          send(jump, 'lostpointercapture', 32);
          const reacquired = keys.left && !keys.right && jump.classList.contains('pressed');
          send(zone, 'pointerup', 33);
          send(jump, 'pointerup', 34);
          return {reason, held, cleared, reacquired};
        });
      } finally { setOnline(false); }
    }, zoneId);
    for (const r of results) assert.ok(r.held && r.cleared && r.reacquired, zoneId + ' ' + JSON.stringify(r));
  }
  await focusRecovery('analogZone');
  // Real touchscreen hit test, then same-task synthetic events to avoid racing the 60 Hz consumer.
  await page.tap('#btnPause');
  await page.waitForSelector('#btnResume', { state: 'visible' });
  await page.tap('#btnResume');
  const input = await page.evaluate(() => {
    const {keys, inputBuffer} = window.testTouch;
    const send = (id, type, pointerId, dx = 0) => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent(type, {bubbles:true, pointerId, pointerType:'touch',
        clientX:r.x + r.width / 2 + dx, clientY:r.y + r.height / 2}));
    };
    const result = {};
    send('analogZone', 'pointerdown', 11);
    send('analogZone', 'pointermove', 11, 30);
    send('tJump', 'pointerdown', 12);
    send('analogZone', 'pointercancel', 99);
    result.multiTouch = keys.right && inputBuffer.jump > 0;
    document.getElementById('btnPause').click();
    document.getElementById('btnResume').click();
    send('analogZone', 'pointerdown', 13);
    send('analogZone', 'pointermove', 13, -30);
    send('tJump', 'pointerdown', 14);
    result.reacquired = keys.left && inputBuffer.jump > 0;
    send('analogZone', 'lostpointercapture', 13);
    send('tJump', 'lostpointercapture', 14);
    result.released = !keys.left && !document.querySelector('.touch-btn.pressed');
    for (const [button, action] of Object.entries({tPunch:'punch', tParry:'parry', tDash:'dash', tBatarang:'batarang'})) {
      send(button, 'pointerdown', 15);
      result[action] = inputBuffer[action] > 0;
      send(button, 'pointerup', 15);
    }
    return result;
  });
  await page.tap('#btnPause');
  await page.tap('#pauseOverlay [data-touch-mode=dpad]');
  await page.tap('#btnResume');
  await page.waitForSelector('#tLeft');
  await bounds();
  await focusRecovery('dpadZone');
  const dpad = await page.evaluate(() => {
    const {keys} = window.testTouch;
    const zone = document.querySelector('#dpadZone');
    const rect = zone.getBoundingClientRect();
    const send = (type, px, py=10) => zone.dispatchEvent(new PointerEvent(type, {pointerId:21, clientX:rect.x+px, clientY:rect.y+py}));
    send('pointerdown', 10);
    const left = keys.left;
    send('pointermove', rect.width-10);
    const right = keys.right && !keys.left;
    send('pointermove', rect.width/2, rect.height-1);
    const down = keys.down && keys.right;
    send('pointermove', rect.width/2);
    const up = !keys.down && keys.right;
    send('lostpointercapture', rect.width-10);
    return left && right && down && up && !keys.right;
  });
  console.log({input, dpad});
  assert.deepEqual(errors, []);
  assert.ok(Object.values(input).every(Boolean) && dpad, 'touch ownership or action buffer');
  assert.ok(px >= 10.9, 'match label under 11 CSS px');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({channel:'chrome', args:['--disable-background-networking']});
  try {
    for (const size of [[375,667],[390,844],[844,390]]) await check(browser, ...size);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
