'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');
function source(name) {
  const start = html.indexOf('  function ' + name + '(');
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf('\n  }', start) + 4);
}
function effectScene(state) {
  const pair = () => [{life:.25}, {life:1}];
  const scene = {
    gameState:state, signalAngle:0, getActiveArena:()=>({}), RAIN_COUNT:0, perfLowMode:false,
    lightningFlash:0, shakeMag:0, camKickX:0, camKickY:0, impactFlash:0,
    popupPool:[], ringBeams:pair(), trails:pair(), popups:pair().map(o=>({...o,y:100,vy:-8})),
    particleCount:2, particlePool:pair().map(o=>({...o,x:0,y:0,vx:8,vy:4}))
  };
  const helpers = ['stepParticles','stepMatchEffects','stepWeather','settleEffects','update'].filter(n=>html.includes('  function '+n+'('));
  vm.runInNewContext(helpers.map(source).join('\n')+'\nupdate(.25)',scene);
  return scene;
}
for (const state of ['gameover','transition']) {
  test(state+' expires effects at zero and advances each survivor once',()=>{
    const scene=effectScene(state);
    for (const list of [scene.ringBeams,scene.trails,scene.popups]) {
      assert.equal(list.length,1);
      assert.equal(list[0].life,.75);
    }
    assert.deepEqual(scene.popups[0],{life:.75,y:98,vy:-7.52});
    assert.equal(scene.particleCount,1);
    assert.deepEqual(scene.particlePool[0],{life:.75,x:2,y:1,vx:8,vy:109});
  });
}
test('pause preserves all effect timers',()=>{
  const scene=effectScene('paused');
  for (const list of [scene.ringBeams,scene.trails,scene.popups,scene.particlePool])
    assert.deepEqual(list.map(o=>o.life),[.25,1]);
});
