'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
function source(name) {
  const start = html.indexOf('  function ' + name + '(');
  assert.ok(start >= 0, name + ' is missing');
  return html.slice(start, html.indexOf('\n  }', start) + 4);
}
let packet;
const host = {
  onlineMode: true, onlineRole: 'host', gameState: 'playing',
  onlineWs: {readyState: 1, bufferedAmount: 0, send: s => {packet = JSON.parse(s)}},
  lastNetSnapshotAt: 0, performance: {now: () => 1000}, lastGuestAckSeq: 5, remoteInputs: {}, totalFixedTicks: 60,
  matchTime: 42, arenaLeft: 110, arenaRight: 890, suddenDeath: false,
  projectiles: [], crates: [], fighters: []
};
const idle = { alive: true, grounded: true, attackTimer: 0, attackWindup: 0, activeSwingStep: 0 };
function snapshot(fighter) {
  host.lastNetSnapshotAt = 0;
  host.fighters = [{ ...idle, id: 'p1', jumpsLeft: 2, tally: { hits: 5, parries: 3, kos: 1 }, ...fighter }];
  host.sendOnlineHostSnapshot();
  // 15 columns as before, then hits, counters and knock-outs for the end card.
  assert.equal(packet.fighters[0].length, 18);
  assert.equal(packet.fighters[0][14], 2);
  assert.deepEqual(Array.from(packet.fighters[0].slice(15)), [5, 3, 1]);
  return packet.fighters[0][10];
}
vm.createContext(host);
vm.runInContext(html.match(/  const POSE = \{[^}]*\};/)[0], host);
vm.runInContext(source('sendOnlineHostSnapshot'), host);
for (const name of ['poseFlags', 'swingClass', 'swingFlags', 'syncSwingCue', 'punchExtension', 'combatTilt']) {
  vm.runInContext(source(name), host);
}
assert.equal(snapshot({}), 3, 'idle packet should remain unchanged');
for (const step of [0, 1, 2]) {
  for (const attackTimer of [.16, .14333, .072, .0004]) {
    const flags = snapshot({attackTimer, activeSwingStep: step, comboStep: (step + 1) % 3});
    assert.equal(flags & 4095, 7, 'legacy active flags');
    const guest = {...idle};
    host.syncSwingCue(guest, flags);
    assert.equal(guest.activeSwingStep, step, 'retain interrupted or advanced combo');
    assert.ok(Math.abs(guest.attackTimer - attackTimer) <= .001, 'within 1 ms of host time');
  }
}
for (const mode of ['isDashAttack','isAirAttack']) {
  const guest = {...idle};
  const flags = snapshot({attackWindup: .055, [mode]: true});
  assert.equal(flags & 4095, 259);
  host.syncSwingCue(guest, flags);
  assert.equal(guest.attackWindup, .055);
  assert.equal(guest.activeSwingStep, 2);
}
const legacy = {...idle, attackTimer: .08, activeSwingStep: 2};
host.syncSwingCue(legacy, 7);
assert.equal(legacy.attackTimer, .08, 'old host leaves edge timer intact');
assert.equal(legacy.activeSwingStep, 0);
const pose = t => host.punchExtension(t);
assert.equal(pose(.16), 1);
assert.equal(pose(.16 - 1/60), 1, 'contact aligned with first hit test');
assert.equal(pose(0), 0);
for (let i = 1; i <= 160; i++) assert.ok(pose(i / 1000) >= pose((i-1) / 1000));
assert.ok(host.combatTilt({...idle, attackWindup:.05}, 0) < 0);
assert.ok(host.combatTilt({...idle, attackTimer:.16}, 1) > 0);
assert.ok(host.combatTilt({...idle, stunTimer:.14}, 0) < 0);
assert.match(html, /if \(isNewSnap\) syncSwingCue\(ff, flags\)/);
assert.match(html, /const punch = punchExtension\(f.attackTimer\)/);
console.log('Phase 4 passed: host snapshots, guest cue timing, legacy flags, anticipation, contact, recoil and recovery');

// Read the real overhead icon draw commands. An attack takes priority over a crown.
const iconBlock=html.slice(html.indexOf('    const topY = ry - 76'),html.indexOf('    // Skip floating canvas nameplate'));
function icons(f) {
  const result=[];
  vm.runInNewContext(iconBlock,{f:{scale:1,...f},rx:200,ry:300,ctx:{
    save(){},restore(){},fillText(text){result.push(text)}
  }});
  return result;
}
assert.deepEqual(icons({isBoss:true,attackWindup:.06}),['⚡']);
assert.deepEqual(icons({isBoss:true}),['👑']);
