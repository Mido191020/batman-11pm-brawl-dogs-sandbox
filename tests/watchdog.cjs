'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r/g,'');
function slice(start,end) {
  const a = html.indexOf(start), b = html.indexOf(end,a);
  assert(a >= 0 && b > a, start);
  return html.slice(a,b);
}
const state = {
  onlineMode:true, onlineRole:'guest', onlineRoomCode:'', remoteInputs:{}, gameState:'playing', document:{hidden:false},
  introTimer:0, lastGuestSnapAt:0, guestWatchStartedAt:0, onlineWs:{readyState:1,send(){}},
  performance:{now:()=>now}, setInterval(fn,ms){ assert.equal(ms,2000); return fn; },
  goToLobby(){ exits++; }, showMobileToast(){ toasts++; }, ws:{}
};
let now = 1, exits = 0, toasts = 0;
vm.runInNewContext([
  slice('  const HOST_SILENCE_MS', ';')+';',
  slice('  function isOnvoRoom()', '\n  }')+'\n  }',
  slice('  function hostWentSilent(', '  function startOnlineMatch('),
  slice('    guestWatchStartedAt = performance.now();\n    const matchSocket', '    updateHudPills(true);'),
  slice('    ws.onclose = () => {','\n  }\n')
].join('\n'),state);
const tick=state.onlinePingTimer;
state.ws.onclose();
assert.equal(exits,0,'stale socket close');
now=15000; state.introTimer=1; tick();
state.introTimer=0; now+=500; tick();
state.lastGuestSnapAt=now; now+=9999; tick();
assert.equal(exits,0,'live host or grace period');
now+=1; tick();
assert.equal(exits,1,'silent host');
assert.equal(toasts,1);
state.onlineRole='host'; tick();
state.onlineRole='guest'; state.gameState='gameover'; tick();
state.gameState='playing'; state.document.hidden=true; now+=60000; tick();
state.document.hidden=false;
vm.runInNewContext(slice('    if (!document.hidden) guestWatchStartedAt', ';')+';',state);
tick();
assert.equal(exits,1,'host, game over and background must not time out');
now+=10000; tick();
assert.equal(exits,2,'no first snapshot after returning');
let roomReturns=0;
state.onlineWs.__isOnvoBridge=true;
state.onlineRoomCode='ABCD1234';
state.backToOnlineRoom=()=>roomReturns++;
state.rejoinOnlineRoom=()=>assert.fail('ONVO cannot rejoin via the relay');
tick();
assert.equal(roomReturns,1,'ONVO stays in its platform room');
assert.equal(exits,2,'ONVO did not discard the bridge');
state.onlineWs={}; tick();
assert.equal(exits,2,'timer from previous socket');
console.log('PASS live and silent host, intro, hidden tab, resume, stale callbacks');
