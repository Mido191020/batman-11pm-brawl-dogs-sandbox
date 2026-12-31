// Usage: node tests/phase1.cjs [capture-directory] [--bench | --quick]
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = pathToFileURL(path.resolve('index.html')).href + '?debug=1';
const dir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null;
if (dir) fs.mkdirSync(dir, {recursive:true});
const errors = [];
const report = {errors, suits:[], viewports:{}, perf:{}};
const suits = 'vigilante cyber crimson dark89 stealth batwoman catwoman batgirl rose_shadow'.split(' ');
async function capture(target, key) {
  if (dir) await target.screenshot({path:path.join(dir,key+'.png'),scale:'css'});
}
async function equip(page, id) {
  await page.evaluate(({id,female})=>{
    document.querySelector('#dockSuits').click();
    document.querySelector('[data-locker-tab='+(female?'female':'male')+']').click();
    document.querySelector('[data-costume='+id+']').click();
  }, {id,female:suits.indexOf(id)>=5});
  const card = page.locator('.costume-card').filter({has:page.locator('[data-costume='+id+']')});
  await card.locator('img').evaluate(i=>i.decode());
  assert.equal((await card.locator('button').innerText()).trim().toLowerCase(),'equipped');
}
async function start(page) {
  await page.evaluate(()=>{document.querySelector('#btnCloseSheet').click();document.querySelector('#btnStartGame').click()});
  await page.waitForFunction(()=>window.__BATMAN_ENGINE__.getState().gameState==='playing');
  await page.waitForTimeout(300);
}
async function controls(page) {
  const check = await page.evaluate(()=>{
    const visible = [...document.querySelectorAll('button,input,[role=button]')].filter(x=>
      x.checkVisibility({opacityProperty:true,visibilityProperty:true}) && x.getBoundingClientRect().width);
    return {count:visible.length,overflow:document.documentElement.scrollWidth-innerWidth,
      clipped:visible.filter(el=>{const r=el.getBoundingClientRect();
        return r.x<-.5||r.y<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5;
      }).map(el=>el.id||el.textContent.trim().slice(0,22))};
  });
  assert(check.count>0);
  assert.equal(check.overflow,0);
  assert.deepEqual(check.clipped,[]);
  return check;
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
  async function open(width=1280,height=720) {
    const mobile=width!==1280;
    const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?3:1.5});
    await page.route(/^https?:/,r=>r.abort());
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{let s=123; Math.random=()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296)});
    await page.goto(url);
    return page;
  }
  try {
    if (!process.argv.includes('--bench')) {
      const page=await open();
      const manifest=JSON.parse(fs.readFileSync('manifest.json'));
      const emblem=await page.locator('#batmanLogo path').getAttribute('d');
      assert(emblem.length>40);
      for(const icon of manifest.icons) assert(decodeURIComponent(icon.src).includes(emblem));
      assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),manifest.icons[0].src);
      assert(await page.locator('#batmanLogo').isVisible());
      await capture(page,'lobby');
      for (const id of suits) {
        await page.reload();
        await equip(page,id);
        const img=page.locator('.costume-card').filter({has:page.locator('[data-costume='+id+']')}).locator('img');
        await img.scrollIntoViewIfNeeded();
        await page.waitForTimeout(350);
        await capture(img,id+'-locker');
        await start(page);
        await capture(page,id+'-live');
        report.suits.push(id);
      }
      await page.close();
      for (const [w,h] of [[390,844],[375,667],[844,390]]) {
        const p=await open(w,h);
        await p.waitForTimeout(450);
        const lobby=await controls(p);
        await capture(p,w+'-lobby');
        await equip(p,'catwoman');
        await start(p);
        report.viewports[w]={lobby,game:await controls(p)};
        await capture(p,w+'-game');
        await p.close();
      }
    }
    if (!process.argv.includes('--quick')) {
      for (const [w,h,rate] of [[1280,720,1],[390,844,4]]) {
        const p=await open(w,h);
        const c=await p.context().newCDPSession(p);
        await c.send('Emulation.setCPUThrottlingRate',{rate});
        await equip(p,'catwoman');
        await start(p);
        await p.waitForTimeout(2700);
        const result=await p.evaluate(async()=>{
          const a=[];
          const t0=await new Promise(requestAnimationFrame);
          let last=t0;
          while(last-t0<5000){const t=await new Promise(requestAnimationFrame);a.push(t-last);last=t}
          a.sort((x,y)=>x-y);
          const {p50Ms,p95Ms,rawP95Ms,maxMs,dprCap,activeVfx,hudInnerHtmlCount,platformCount,gameState}=window.__BATMAN_ENGINE__.getState();
          const context=document.querySelector('#gameCanvas').getContext('2d').getContextAttributes?.() ?? null;
          return {context,gameState,p50Ms,p95Ms,rawP95Ms,maxMs,dprCap,activeVfx,hudInnerHtmlCount,platformCount,
            wholeRun:{fps:+(a.length*1000/(last-t0)).toFixed(1),p95:+a[Math.floor(a.length*.95)].toFixed(1),
              max:+a.at(-1).toFixed(1),over33:a.filter(x=>x>33.3).length,frames:a.length}};
        });
        assert.equal(result.gameState,'playing');
        assert.equal(result.hudInnerHtmlCount,0);
        assert.equal(result.platformCount,0);
        report.perf[w]=result;
        await p.close();
      }
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify(report));
  } finally {
    if (dir) fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(report,null,2));
    await browser.close();
  }
})().catch(err=>{console.error(err);process.exitCode=1});
