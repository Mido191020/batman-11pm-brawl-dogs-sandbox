'use strict';
// Run from the project root with Playwright on NODE_PATH and Chrome installed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');

// Only expose a read-only snapshot in the intercepted HTML, never in the shipped client.
const marker = 'window.__BATMAN_ENGINE__ = {';
const source = fs.readFileSync('index.html','utf8');
assert(source.includes(marker));
const html = source.replace(marker, `
  window.readPlayer = () => {
    const p = fighters.find(f => f.isPlayer);
    return {gameState, introTimer, matchTime, totalFixedTicks, right:keys.right,
      x:p?.x, y:p?.y, vy:p?.vy, grounded:p?.grounded, dash:p?.dashTimer,
      attack:p?.attackTimer, windup:p?.attackWindup};
  };
  ${marker}`);

async function play() {
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route('**/*', r=>r.request().isNavigationRequest()
      ? r.fulfill({body:html,contentType:'text/html; charset=utf-8'}) : r.abort());
    await page.addInitScript(()=>{
      let seed=123;
      Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    });
    await page.goto('https://gameplay.invalid/?debug=1');
    const read = ()=>page.evaluate(()=>window.readPlayer());
    const click = id=>page.locator('#'+id).click();
    const waitState = state=>page.waitForFunction(s=>window.readPlayer().gameState===s,state);
    await click('btnStartGame');
    await waitState('playing');
    await page.waitForFunction(()=>window.readPlayer().introTimer<=0 && window.readPlayer().grounded);
    const start=await read();
    await page.keyboard.down('ArrowRight');
    await page.waitForFunction(x=>window.readPlayer().x>x+10,start.x);
    await page.keyboard.up('ArrowRight');
    assert.equal((await read()).right,false);
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction(y=>{
      const p=window.readPlayer();
      return !p.grounded && p.vy<0 && p.y<y-4;
    },start.y);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>window.readPlayer().attack>0);
    await page.keyboard.press('Shift');
    await page.waitForFunction(()=>window.readPlayer().dash>0);
    await page.waitForFunction(()=>window.readPlayer().grounded);
    await page.keyboard.down('ArrowRight');
    await page.keyboard.press('Escape');
    await waitState('paused');
    const paused=await read();
    assert.equal(paused.right,false,'pause must release held movement');
    await page.keyboard.up('ArrowRight');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.deepEqual(await read(),paused,'simulation advanced during pause');
    await click('btnResume');
    await waitState('playing');
    await page.waitForFunction(t=>window.readPlayer().matchTime<t,paused.matchTime);
    await click('btnPause');
    await waitState('paused');
    await click('btnPauseExit');
    await waitState('lobby');
    await click('btnStartGame');
    await waitState('playing');
    const fresh=await read();
    assert.equal(fresh.x,start.x);
    assert.equal(fresh.right,false);
    assert.equal(fresh.dash,0);
    assert.equal(fresh.attack,0);
    await click('btnExitHud');
    await waitState('lobby');
    assert.deepEqual(errors,[]);
    console.log('PASS desktop movement, jump, punch, dash, pause freeze, resume, fresh match and both exits');
  } finally { await browser.close(); }
}
play().catch(e=>{console.error(e);process.exitCode=1});
