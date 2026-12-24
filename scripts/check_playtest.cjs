'use strict';
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const dir=process.argv[2];
const read=file=>fs.readFileSync(path.join(dir,file),'utf8').trim();
const rows=file=>read(file).split(/\r?\n/).map(s=>JSON.parse(s));
const summary=JSON.parse(read('summary.json'));
const games=rows('telemetry.jsonl'), inputs=rows('inputs.jsonl');
assert.ok(games.length>0 && games.length===summary.requested && summary.failed===0,'incomplete or failed campaign');
assert.equal(summary.passed,games.length);
const suits=new Set(), arenas=new Set(), modes=new Set();
let seats=0, completed=0, used=0,actions=0;
for(const [index,g] of games.entries()){
  assert.equal(g.run,index+1);
  assert(g.ok && g.build===summary.build);
  assert.equal(g.players,summary.mode==='live'?index+2:1);
  assert.equal(g.metrics.length,g.players);
  assert.equal(new Set(g.metrics.map(m=>m.localId)).size,g.players);
  const fight=inputs.filter(r=>r.run===g.run);
  assert(g.metrics.some(m=>m.damage>0),'no combat damage');
  if(fight.some(r=>r.peakDamage!==undefined)) assert(fight.some(r=>r.peakDamage>0),'no damage in input journal');
  for(const [i,m] of g.metrics.entries()){
    const samples=fight.filter(r=>r.i===i);
    const commands=samples.filter(r=>r.action);
    assert(commands.length>0 && commands.length===m.actions);
    assert.equal(samples.length,m.steps);
    assert(samples.at(-1).tick>samples[0].tick,'no physics progress');
    assert(samples.every((r,j)=>!j||r.tick>=samples[j-1].tick));
    assert(m.fps>0 && m.p95ms>0 && m.suit===g.suits[i]);
    if(g.mode==='live'){
      assert.equal(m.role,i?'guest':'host');
      if(i) assert(samples.some(r=>r.ack>0),'missing guest acknowledgement');
    }
    if(m.end==='timebox') assert(m.elapsedMs>=summary.secondsPerFight*1000);
    else assert(['gameover','transition'].includes(m.end),'unexpected match exit');
    used+=samples.length;actions+=commands.length;seats++;
    suits.add(m.suit);arenas.add(m.arena);modes.add(g.mode);
  }
  if(g.metrics.every(m=>m.end==='gameover'))completed++;
}
assert.equal(inputs.length,used);
console.log(JSON.stringify({build:summary.build,mode:summary.mode,sessions:games.length,completed,seats,actions,samples:used,suits:[...suits],arenas:[...arenas],modes:[...modes]}));
