'use strict';
// Execute the actual authority input block. Only presentation hooks are stubbed.
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8').replaceAll('\r', '');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, 'Missing client section ' + start);
  return html.slice(i, j);
}
function fn(name) {
  return section('  function ' + name + '(', '\n  }') + '\n  }';
}
// Who steers a fighter and what they do, as stepFighter() calls it, up to the strike.
const controlBlock = section('    const seat = remoteSeat(f);','    stepStrike(f, dt);');
const run = new Function('id', 'action', 'state', 'held', 'distance', 'onlineGuestDisconnected', `
  const gameState = 'playing', onlineMode = true, onlineRole = 'host', dt = 1/60;
  const ARENA_Y = 420, analogAxisX = 0;
  const keys = id === 'p1' ? held : {right:true};
  const remoteKeys = id === 'p2' ? held : {right:true};
  const inputBuffer = id === 'p1' ? action : {};
  const remoteBuffer = id === 'p2' ? action : {};
  const firstGuestSeat = {keys: remoteKeys, buffer: remoteBuffer}, remoteInputs = {}, onlineSelfPid = 'p1';
  const f = { id, isPlayer:id === 'p1', alive:true, grounded:true, x:300, y:420, scale:1,
    facing:1, costume:{speedMult:1}, vx:0, vy:0, knockVx:0, invulnTimer:0, dashTimer:0,
    stunTimer:0, attackTimer:0, attackWindup:0, dashCooldown:0, comboStep:0, jumpsLeft:2, dropTimer:0, comboChainTimer:0, surgeTimer:0, titanTimer:0, ventCooldown:0, speechTimer:0, ...state };
  const fighters = [f, {id:'rival', alive:true, x:300-distance, y:420}];
  let nextProjId = 0;
  const projectiles = [];
  const spawnBurst = () => {}, sfxDash = spawnBurst, sfxStep = spawnBurst, sfxJump = spawnBurst, sfxBatarang = spawnBurst;
  function updateAI(bot) { bot.ai = true; startAttack(bot); }
  ${['tryDash','tryBotDash','startAttack','throwBatarang','startParry','tryJump','remoteSeat','runToward','steerFighter'].map(fn).join('\n')}
  ${controlBlock}
  return {f, action, projectiles};
`);
function both(action, state = {}, held = {}, distance = 50) {
  const p = ['p1','p2'].map(id => run(id, {...action}, state, held, distance, false));
  for (const {f, projectiles} of p) {
    delete f.id;
    delete f.isPlayer;
    for (const shot of projectiles) delete shot.ownerId;
  }
  assert.deepEqual(p[1], p[0], JSON.stringify({action,state,held,distance}));
  return p[0];
}
for (const [state,time] of [[{},.072],[{grounded:false},.065],[{dashTimer:.1},.055]]) {
  const {f,action} = both({punch:.13},state);
  assert.equal(f.attackWindup,time);
  assert.equal(f.facing,-1);
  assert.equal(action.punch,0);
}
assert.equal(both({punch:.13},{},{right:true}).f.facing,1);
assert.equal(both({punch:.13},{},{},110).f.facing,1);
assert.equal(both({batarang:.13},{},{},359).projectiles[0].vx,-690);
assert.equal(both({batarang:.13},{},{},360).projectiles[0].vx,690);
assert.equal(both({batarang:.13},{},{right:true}).projectiles[0].vx,690);
const {f} = both({dash:.13},{},{left:true});
assert.deepEqual([f.dashCooldown,f.dashTimer,f.invulnTimer,f.knockVx],[.68,.145,.15,-540]);
assert.equal(both({dash:.13},{invulnTimer:.5}).f.invulnTimer,.5);
assert.equal(both({jump:.13}).f.vy,-650);
const quickTap = both({jump:.13,cut:.13});
assert.equal(quickTap.f.vy,-650);
assert.equal(both(quickTap.action,quickTap.f).f.vy,-552.5);
assert.equal(both({jump:.13},{grounded:false,jumpsLeft:1}).f.jumpsLeft,0);
assert.equal(both({jump:.13},{grounded:false,jumpsLeft:0}).f.vy,0);
assert.ok(both({}, {grounded:false}, {right:true}).f.vx > 120);
const predict = section('    const dir = (keys.right', '    if (step.jump');
const guestStep = new Function('ff','keys','dt',fn('applyMovementDrag')+fn('runToward')+predict+'return ff.vx;');
const hostStep = new Function('f','dt',fn('applyMovementDrag')+section('    applyMovementDrag(f, dt);','    // Spring-back')+'return f.vx;');
for (const grounded of [true,false]) for (const vx of [-210,0,330]) {
  const {f} = both({}, {grounded,vx}, {right:true});
  assert.equal(guestStep({...f,vx},{right:true},1/60),hostStep(f,1/60));
}
assert.equal(both({parry:.13}).f.parryTimer,.28);
assert.equal(both({punch:.13,dash:.13}).f.attackWindup,.055);
assert.ok(both({punch:.13},{attackCooldown:.1}).action.punch>0);
assert.equal(both({dash:.13},{stunTimer:.1},{right:true}).f.knockVx,210/60);
for (const [id,left] of [['bot',false],['p2',true]]) {
  const bot = run(id,{punch:.13},{},{},50,left).f;
  assert.ok(bot.ai);
  assert.equal(bot.attackWindup,.24);
  assert.equal(bot.facing,1);
}
const tick = new Function(fn('tickInputBuffer') + '; return tickInputBuffer;')();
const buffer = {jump:.13, punch:.13, batarang:.13, parry:.13, surge:.13, dash:.13};
for (let i=0; i<7; i++) tick(buffer,1/60);
assert.ok(Object.values(buffer).every(t => t>0));
tick(buffer,1/60);
assert.ok(Object.values(buffer).every(t => t===0));
const tap = new Function('elapsed', `
  let lastTapTime=0, lastTapDir=1;
  const onlineMode=true, inputBuffer={}, performance={now:()=>elapsed}, ensureAudio=()=>{};
  ${fn('queueInput')}
  ${fn('noteDirTap')}
  noteDirTap(1);
  return inputBuffer.dash;
`);
assert.equal(tap(259), .13);
assert.equal(tap(260), undefined);
console.log('PASS phase 2 authority parity and AI fallback');

// A lethal impact freezes longer than the offline input window.
const freeze = new Function('inputBuffer', 'hitstop', `
  const comboTimer=0, dt=1/60, onlineMode=false, fighters=[], projectiles=[], crates=[];
  let shakeMag=0;
  function stepParticles(){}
  ${fn('tickInputBuffer')}
  ${fn('rememberPlaces')}
  ${section('    if (comboTimer > 0) {','    matchTime = Math.max(0, matchTime - dt);')}
`);
const frozenJump = {jump:.12};
for (let i=0;i<10;i++) freeze(frozenJump,.155-i/60);
assert.equal(frozenJump.jump,.12,'hitstop consumed the offline jump');
freeze(frozenJump,0);
assert.ok(frozenJump.jump < .12);

const wire = {jump:.13, cut:.13, punch:.13};
const send = new Function('inputBuffer', `
  const onlineMode=true, onlineRole='guest', gameState='playing', keys={}, guestInputHistory=[];
  let guestInputSeq=0, lastSentInputSig='', lastNetInputAt=0, sent;
  const onlineWs={readyState:1,send(){throw Error('temporary failure')}};
  const guestStep = {};
  ${fn('sendGuestInput')}
  ${fn('syncOnlineGuest')}
  syncOnlineGuest(0,true);
  const failed = [inputBuffer.jump,inputBuffer.punch,guestInputSeq,guestInputHistory.length,lastSentInputSig];
  onlineWs.send = packet => sent = JSON.parse(packet);
  syncOnlineGuest(0,true);
  return {failed,sent,guestInputHistory};
`)(wire);
assert.deepEqual(send.failed,[.13,.13,0,0,'']);
assert.ok(send.sent.j && send.sent.cut && send.sent.p && send.sent.seq===1);
assert.equal(send.guestInputHistory.length,1);
assert.equal(wire.jump,0);

const predictJump = new Function('ff','jump','shortHop', 'const step = {jump, shortHop};' +
  section('    if (step.jump','    ff.vy += GRAVITY'));
const flyer={jumpsLeft:2,grounded:true};
predictJump(flyer,true,true);
assert.equal(flyer.vy,-650);
predictJump(flyer,false,false);
assert.equal(flyer.vy,-552.5);
predictJump(flyer,false,false);
assert.equal(flyer.vy,-552.5);

const reset = new Function(`
  const touchResetHooks=[], keys={}, inputBuffer={},document={querySelectorAll:()=>[]};
  let lastTapDir=1,lastTapTime=110;
  ${fn('resetInputs')}
  resetInputs();
  return lastTapDir;
`);
assert.equal(reset(),0,'pause must cancel the previous directional tap');
