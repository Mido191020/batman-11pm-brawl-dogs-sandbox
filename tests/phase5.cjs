// Run from the repository root. The optional input permits checking the pre-change build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const start = html.indexOf('function capePortrait(');
const source = html.slice(start < 0 ? html.indexOf('const SVG_PORTRAIT') : start, html.indexOf('const DEFAULT_PROFILE'));
const suits = vm.runInNewContext(source + '\nCOSTUMES', {}, {timeout: 1000});
assert.equal(suits.length, 9);
assert.equal(new Set(suits.map(s => s.img)).size, 9);
const ctx = new Proxy({}, {get: (_, key) => (...args) => {
  for (const n of args) if (typeof n === 'number') assert(Number.isFinite(n), key);
}});
const renderer = html.slice(html.indexOf('const suitLayers ='), html.indexOf('let cachedLobbySpotKey')) + '\ndrawCapeFighter';
let allocations = 0;
function makeRenderer(context, brush) {
  const document = {createElement() { allocations++; return {getContext:()=>brush}; }};
  return vm.runInNewContext(renderer, {ctx:context, COSTUMES:suits, document});
}
const draw = makeRenderer(ctx, ctx);
for (const costume of suits) {
  assert.equal(costume.cost + costume.crownsReq, 0);
  assert.match(costume.img.slice(0, 22), /^data:image\/svg\+xml/);
  const svg = decodeURIComponent(costume.img.slice(costume.img.indexOf(',') + 1));
  assert(svg.includes('viewBox="0 0 160 160"'), costume.id);
  assert(!/undefined|NaN|href=["']https?:/.test(svg));
  if (costume.id === 'catwoman') continue;
  for (const vx of [-335, 0, 335]) for (const grounded of [true, false]) {
    const f = {costume, x: 40, vx, vy:-650, grounded, isPlayer:true, attackTimer:0, dashTimer:0, stunTimer:0, flashWhite:0};
    const before = JSON.stringify(f);
    draw(f, 300, f.x, 1.2, vx !== 0, Math.abs(vx) / 335, 1, -10, 8, costume.accent);
    assert.equal(JSON.stringify(f), before, costume.id + ' render changed simulation');
  }
}
console.log('PASS 9 unique embedded portraits and 48 cape render probes');
const calls = [];
const recorder = new Proxy({}, {get: (_,key) => (...args) => calls.push([key,...args])});
const renderStyle = makeRenderer(recorder, ctx);
function trace(isPlayer, hasCustomStyle) {
  calls.length=0;
  const costume=suits.find(s=>s.id==='vigilante');
  renderStyle({costume,isPlayer,hasCustomStyle,batEars:'arkham',batEmblem:'oval',grounded:true,vx:0,vy:0,attackTimer:0,dashTimer:0,stunTimer:0,flashWhite:0},300,40,1,false,0,1,0,0,costume.accent);
  return JSON.stringify(calls);
}
assert.equal(trace(false,true),trace(true,true),'remote style must match own view');
assert.notEqual(trace(false,false),trace(true,true),'plain bot must not gain custom overlays');
console.log('PASS remote style and bot control');

const screen = new Proxy({}, {get:(_,key)=>key==='globalAlpha'?1:(...args)=>calls.push([key,...args])});
function renderLayers(draw, costume, changes={}) {
  calls.length=0;
  const fighter = {costume,x:40,vx:0,vy:0,grounded:true,attackTimer:0,dashTimer:0,stunTimer:0,flashWhite:0,...changes};
  draw(fighter,300,40,0,false,0,1,0,0,costume.accent);
  return calls.filter(c=>c[0]==='drawImage').length;
}
const cachedDraw = makeRenderer(screen, ctx);
for (const suit of suits.filter(s=>s.id!=='catwoman')) {
  const count = allocations;
  assert.equal(renderLayers(cachedDraw,suit),2);
  assert.equal(renderLayers(cachedDraw,suit),2);
  assert.equal(renderLayers(cachedDraw,suit,{stunTimer:.1}),1);
  assert.equal(renderLayers(cachedDraw,suit,{flashWhite:.1}),0);
  assert.equal(allocations-count,2,'reuse both surfaces');
}
assert.equal(renderLayers(makeRenderer(screen,null),suits[0]),0,'missing surface uses vector path');
console.log('PASS layer reuse, stun, white flash and vector fallback');

for (const suit of suits.filter(s => s.gender !== 'female')) {
  const arcs = [];
  const brush = new Proxy({}, {get: (_, k) => (...args) => { if (k === 'arc') arcs.push(args); }});
  vm.runInNewContext(renderer + ';paintHead(brush,suit,"#fff",false,-53,false,false)', {brush,suit});
  assert.ok(arcs.some(([x,y,r]) => x === 0 && y === -53 && r === 9.8), suit.id);
}
