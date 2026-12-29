'use strict';
// Run in Node without loading any external packages. Exercise the real frame loop
// at controlled cadence. Canvas width/height writes clear the current frame.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.argv[2] || require('node:path').join(__dirname, '../index.html'), 'utf8').replaceAll('\r','');
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert(a >= 0 && b > a, 'Missing frame-loop boundary ' + start);
  return source.slice(a, b);
}
function engine(nativeDpr) {
  const context = vm.createContext({window:{devicePixelRatio:nativeDpr,matchMedia:()=>({matches:false})}, navigator:{maxTouchPoints:0}});
  vm.runInContext(`
    let resets=0, builds=0, draws=0, intact=false, cost=1, clock=0;
    const canvas={clientWidth:1280,clientHeight:720,get width(){return this.w},set width(v){this.w=v;resets++;intact=false},
      get height(){return this.h},set height(v){this.h=v;resets++;intact=false}};
    const grad=()=>({addColorStop(){}}), ctx={createLinearGradient:grad,createRadialGradient:grad,setTransform(){}};
    const arena={id:'one',sky:[],roof:[]},getActiveArena=()=>arena,isCatwomanPov=()=>false;
    const buildParallaxLayers=()=>{builds++;farSkylineCanvas={};midSkylineCanvas={}};
    const WORLD_H=560,ARENA_Y=420,FIXED_DT=1/60;
    let width=1280,height=720,dpr=1,gameState='playing',accumulator=0,totalFixedTicks=0,lastTime=1,rafId=0;
    const performance={now:()=>clock},requestAnimationFrame=()=>1,update=()=>{},draw=()=>{intact=true;draws++;clock+=cost};
    const document={hidden:false};
    ${section('let lastCdText =', 'function haptic(')}
    ${section('let cachedSkyGrad =', 'function syncPersonaTheme(')}
    ${section('function rebuildArenaVisuals()', "window.addEventListener('resize', resizeCanvas)")}
    ${section('function loop(now)', '// Module 1: Clean internal diagnostics')}
    resizeCanvas();
    function frames(n,dt){for(let i=0;i<n;i++)loop(lastTime+dt)}
  `,context);
  return code=>vm.runInContext(code,context);
}
const run=engine(1.5);
assert.equal(run('builds'),1);
assert.equal(run('resets=0; resizeCanvas(); resets'),0,'same size must preserve backing store');
assert.equal(run('canvas.clientWidth=1200; resizeCanvas(); builds'),1,'CSS resize reuses both skyline layers');
assert.equal(run("arena.id='two'; rebuildArenaVisuals(); rebuildArenaVisuals(); builds"),2,'rebuild once per arena change');
assert.equal(run('frames(180,33); dpr'),1,'sustained pressure reduces resolution');
assert.equal(run('builds'),2,'DPR must reuse skyline');
// Since 2026-12-29 a match gets one resize: each one repaints the cached city and was felt as a freeze.
assert.equal(run('frames(600,33); dpr'),1,'never a second resize in the same match');
assert.equal(run('frames(1900,16.67); dpr'),1,'never step DPR back up mid-match');
assert.equal(run("gameState='lobby'; frames(1900,16.67); dpr"),1.5,'restore clear image on sustained recovery outside active combat');
assert.equal(run('perfLowMode'),false);
const low=engine(1);
assert.equal(low('resets=0; frames(30,16); frames(1,500); frames(29,16); resets'),0,'one stall must not lower quality');
assert.equal(low('longFrameCount'),1);
assert.equal(low('longestFrameMs'),500);
assert.equal(low('frames(12,121); frames(3,16); rawP95Ms'),121,'retain intervals over 120 ms');
assert.equal(low('totalFixedTicks <= 75*6'),true);
const stressed=engine(1);
// The first two seconds only drop rain and sparks, so the resize comes after about 4.5 s.
for(let i=0;i<160;i++)assert(stressed('frames(1,33);intact'),'adaptive resizing erased the drawn frame');
assert.equal(stressed('dpr'),0.85,'skip ineffective 1.15 and 1.0 caps on native 1x');
assert.equal(stressed('builds'),1);

const busy=engine(3);
assert.equal(busy("frames(180,16); dpr"),1.5);
assert.equal(busy("cost=20; frames(145,16); [perfLowMode, dpr].join()"),'true,1.5','CPU pressure drops rain and sparks first');
assert.equal(busy("frames(170,16); dpr"),1.15,'CPU pressure alone should trigger a reduction');
assert.equal(busy("cost=13; frames(650,17); dpr"),1.15,'recovery requires both work and cadence headroom');
assert.equal(busy("cost=3; frames(600,17); dpr"),1.15,'never step DPR back up mid-match');
assert.equal(busy("gameState='lobby'; frames(600,17); dpr"),1.5,'restore DPR outside active combat');
console.log('PASS phase 3: cache invalidation, resize timing, long frames, quality and recovery');
const focus = engine(1);
assert.equal(focus('document.hidden=true; frames(2,800); document.hidden=false; frames(1,500); longFrameCount'),0);
assert.equal(focus('frames(1,170); longFrameCount'),1,'visible stall after resume must still count');

// Role changes can reuse the same name, costume and id. Refresh the local charge meter.
const hud = vm.createContext({
  fighters:[{id:'p2',name:'Twin',costume:{id:'one'},alive:true,stocks:2,damage:0,surge:50,isPlayer:false}],
  selectedMode:'quick',roundStage:2,onlineMode:false,
  hudFighters:{appendChild(){}},
  document:{createElement:()=>({style:{},classList:{toggle(){}},appendChild(){}})}
});
const hudRun = script => vm.runInContext(script,hud);
hudRun(section('  let hudRedrawCount', '  // --- Rendering (Module 3:'));
hudRun('updateHudPills(true); updateHudPills()');
assert.equal(hudRun('hudRedrawCount'),1);
hudRun('fighters[0].isPlayer=true; updateHudPills()');
assert.equal(hudRun('hudCardRefs[0].surgeSpan?.textContent'),'⚡50%');
hudRun("selectedMode='tournament'; updateHudPills()");
assert.equal(hudRun('hudCardRefs[0].stocksSpan.textContent'),'●●');
hudRun('fighters[0].damage=101; updateHudPills()');
assert.equal(hudRun('hudCardRefs[0].lastDmgTier'),2);

const drawCalls = [];
const fightBlock=section('function drawFighters(alpha)', 'function drawCrate(') + '\ndrawFighters(.5)';

vm.runInNewContext(fightBlock,{
  view:{roaming:true,scale:390/620,camX:310,shakeX:0},width:390,
  performance:{now:()=>1},drawFighter:f=>drawCalls.push(f.id),
  fighters:[{id:'visible',x:300},{id:'offscreen',x:950},{id:'entering',x:860,prevX:550},
    {id:'edge',x:655},{id:'speech',x:950,speechTimer:1}]
});
assert.deepEqual(drawCalls,['visible','entering','edge','speech']);
