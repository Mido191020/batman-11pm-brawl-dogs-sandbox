'use strict';
// Run from the repository root. Never open public rooms in a local soak.
const {chromium}=require('playwright');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {randomBytes}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const [mode='local',runs='9',seconds='15']=process.argv.slice(2);
const live=mode==='live', count=Number(runs), duration=Number(seconds);
assert(['local','live'].includes(mode));
assert(Number.isInteger(count)&&count>=1&&count<=(live?3:100));
assert(Number.isInteger(duration)&&duration>=8&&duration<=(live?30:120));
const out=fs.mkdtempSync(path.join(os.tmpdir(),'brawl-qa-'));
console.log('Evidence',out);
const original=fs.readFileSync('index.html','utf8');
const build=execFileSync('git',['hash-object','index.html'],{encoding:'utf8'}).trim();
const endpoint='wss://batman-11pm-rooms.at744245.workers.dev';
if(live) assert(original.includes("const ONLINE_WS_BASE = '"+endpoint+"'"));
const html=original.replace('window.__BATMAN_ENGINE__ = {',
  'window.qaRead=()=>({intro:introTimer,mode:selectedMode,roster:onlinePlayers.length,suit:fighters.find(f=>f.isPlayer)?.costume.id}); window.__BATMAN_ENGINE__ = {');
assert.notEqual(html,original);
const suits='vigilante cyber crimson dark89 stealth batwoman catwoman batgirl rose_shadow'.split(' ');
const arenas=['gotham_tower','neon_helipad','storm_spire'];
const log=(name,row)=>fs.appendFileSync(path.join(out,name+'.jsonl'),JSON.stringify(row)+'\n');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const results=[];
let stop=false;
process.once('SIGINT',()=>{stop=true});
async function open(browser,seed,suit,arena,errors,code) {
  const p=await browser.newPage({viewport:{width:960,height:540},serviceWorkers:'block'});
  p.setDefaultTimeout(16000);
  p.on('pageerror',()=>errors.push('uncaught page exception'));
  p.on('websocket',ws=>{
    if(!live||ws.url().split('?')[0]!==endpoint+'/room/'+code) errors.push('unexpected socket');
    ws.on('socketerror',()=>errors.push('WebSocket error'));
  });
  await p.route('**/*',r=>r.request().url()==='http://127.0.0.1/'?
    r.fulfill({contentType:'text/html; charset=utf-8',body:html}):r.abort());
  await p.addInitScript(seed=>{
    let n=seed;
    Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296);
  },seed);
  await p.goto('http://127.0.0.1/');
  await p.fill('#playerNameInput','QA'+seed);
  await p.evaluate(({suit,arena,female})=>{
    const click=s=>document.querySelector(s).click();
    if(document.querySelector('#btnMuteLobby').getAttribute('aria-pressed')==='true') click('#btnMuteLobby');
    click('#dockSuits');
    click('[data-locker-tab='+ (female?'female':'male')+']');
    click('[data-costume='+suit+']');
    click('#btnCloseSheet');
    click('[data-arena='+arena+']');
  },{suit,arena,female:suits.indexOf(suit)>=5});
  if(live){
    await p.click('#btnOnlineOpen');
    await p.fill('#onlineCodeInput',code);
    await p.click('#btnOnlineJoin');
    await p.waitForFunction(()=>window.__BATMAN_ENGINE__.getState().onlineRole);
  }
  return p;
}
async function fight(p,i,meta,errors){
  await p.waitForFunction(()=>window.__BATMAN_ENGINE__.getState().gameState==='playing'&&window.qaRead().intro<=0);
  await p.evaluate(()=>{
    const frames=window.qaFrames=[];
    let last;
    requestAnimationFrame(function frame(t){
      if(last!==undefined) frames.push(t-last);
      last=t; requestAnimationFrame(frame);
    });
  });
  const start=Date.now();
  let held='',actions=0,steps=0,first,ack=0,damage=0,tick=-1,lastAdvance=start,end='timebox',localId;
  const press=async k=>{await p.keyboard.press(k);actions++};
  while(!stop&&Date.now()-start<duration*1000){
    const {s,fs,q}=await p.evaluate(()=>({s:window.__BATMAN_ENGINE__.getState(),fs:window.__BATMAN_ENGINE__.getFighters(),q:window.qaRead()}));
    if(s.gameState!=='playing'){end=s.gameState;break}
    assert.equal(fs.filter(f=>f.isPlayer).length,1,'local seat count');
    assert(fs.every(f=>[f.x,f.y,f.vx,f.vy,f.damage].every(Number.isFinite)),'invalid fighter state');
    const me=fs.find(f=>f.isPlayer);
    localId=me.id;
    if(live) assert.equal(fs.length,meta.players,'seat count');
    if(!first){
      first={suit:q.suit,arena:s.arenaId,role:s.onlineRole,story:s.storyActive,mode:q.mode};
      assert.equal(q.suit,meta.suits[i],'wrong equipped suit');
      if(!s.storyActive) assert.equal(s.arenaId,meta.arena,'wrong arena');
      if(meta.mode==='story') assert(s.storyActive);
      if(!live&&!s.storyActive) assert.equal(q.mode,meta.mode);
    }
    if(s.totalFixedTicks!==tick){tick=s.totalFixedTicks;lastAdvance=Date.now()}
    assert(Date.now()-lastAdvance<3000,'simulation stopped');
    ack=Math.max(ack,s.guestAckSeq);
    damage=Math.max(damage,...fs.map(f=>f.damage));
    const nearest=fs.filter(f=>!f.isPlayer&&f.alive).sort((a,b)=>Math.abs(me.x-a.x)-Math.abs(me.x-b.x))[0];
    const dx=nearest?nearest.x-me.x:0, d=Math.abs(dx);
    const dir=me.alive&&nearest&&d>32?(dx>0?'ArrowRight':'ArrowLeft'):'';
    if(dir!==held){
      if(held) await p.keyboard.up(held);
      if(dir) await p.keyboard.down(dir);
      held=dir;
    }
    let action='';
    if(nearest&&me.alive&&me.stunTimer<=0){
      if(me.surge>=100) action='q';
      else if(nearest.attackWindup>0&&d<80) action='k';
      else if(me.jumpsLeft>0&&(me.y-nearest.y>54||me.y>450)) action='ArrowUp';
      else if(d<68) action='Space';
      else if(d>195&&me.batarangCooldown<=0) action='e';
      else if(d>140&&me.dashCooldown<=0) action='v';
      if(action) await press(action);
    }
    log('inputs',{run:meta.run,i,t:Date.now()-start,tick,dir,action,dx:Math.round(dx),damage:me.damage,peakDamage:damage,ack});
    steps++;
    if(errors.length) throw Error(errors[0]);
    await sleep(115);
  }
  if(held) await p.keyboard.up(held);
  const frames=await p.evaluate(()=>window.qaFrames);
  assert(steps>1&&actions>0&&frames.length>1,'insufficient combat evidence');
  if(live&&i>0) assert(ack>0,'guest input not acknowledged');
  frames.sort((a,b)=>a-b);
  return {...first,localId,steps,actions,ack,damage,end,elapsedMs:Date.now()-start,
    fps:+(frames.length*1000/frames.reduce((a,b)=>a+b,0)).toFixed(1),
    p95ms:+frames[Math.floor(frames.length*.95)].toFixed(1)};
}
async function run(browser,n){
  const players=live?n+2:1, errors=[], code=live?randomBytes(4).toString('hex').toUpperCase():'';
  const meta={build,run:n+1,seed:11000+10*n,players,mode:live?'live':['tournament','boss','story'][(n+Math.floor(n/9))%3],
    arena:arenas[(Math.floor(n/3)+n)%3],suits:Array.from({length:players},(_,i)=>suits[(n+i)%9])};
  let stage='open';
  try{
    const pages=[];
    for(let i=0;i<players;i++){
      const p=await open(browser,meta.seed+i,meta.suits[i],meta.arena,errors,code);
      pages.push(p);
      if(live) assert.equal(await p.evaluate(()=>window.__BATMAN_ENGINE__.getState().onlineRole),i?'guest':'host','unexpected seat');
    }
    stage='start';
    const h=pages[0];
    if(live){
      await h.waitForFunction(n=>window.qaRead().roster===n,players);
      await h.click('#btnOnlineStart');
    } else if(meta.mode==='story'){
      await h.click('#btnStoryOpen');await h.click('[data-story-ch="1"]');
    } else {
      await h.evaluate(m=>document.getElementById(m==='boss'?'modeBoss':'modeTournament').click(),meta.mode);
      await h.click('#btnStartGame');
    }
    stage='fight';
    const settled=await Promise.allSettled(pages.map((p,i)=>fight(p,i,meta,errors)));
    const failure=settled.find(r=>r.status==='rejected');
    if(failure) throw failure.reason;
    const metrics=settled.map(r=>r.value);
    assert.equal(new Set(metrics.map(m=>m.localId)).size,players,'duplicate seat');
    assert(metrics.some(m=>m.damage>0),'no damage observed');
    if(errors.length) throw Error(errors[0]);
    return {...meta,ok:true,metrics};
  }catch(e){
    const reason=String(e.message).split('\n')[0].replaceAll(code||'NO_ROOM','[room]').replace(/wss?:\/\/\S+/g,'[socket]').slice(0,160);
    const row={...meta,ok:false,stage,reason,errors:errors.slice(0,4)};
    log('bugs',row);
    return row;
  }finally{await Promise.all(browser.contexts().map(c=>c.close()))}
}
(async()=>{
  const b=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--mute-audio']});
  try{
    for(let i=0;i<count&&!stop;i++){
      const row=await run(b,i);
      results.push(row);log('telemetry',row);console.log(JSON.stringify(row));
      if(!row.ok&&(live||results.slice(-3).filter(x=>!x.ok).length===3))break;
    }
  }finally{await b.close()}
  const passed=results.filter(r=>r.ok).length;
  const report={mode,build,requested:count,attempted:results.length,passed,failed:results.length-passed,secondsPerFight:duration};
  fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2));
  console.log(report);
  if(passed!==count||stop) process.exitCode=1;
})().catch(e=>{console.error(e.name);process.exitCode=1});
