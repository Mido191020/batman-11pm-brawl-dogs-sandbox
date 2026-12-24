'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('index.html','utf8');
function fixture(clipboard, copyCommand, embedded = false) {
  const state = {success:0, commands:0, toasts:[], opened:0};
  const elements = {
    manualDialog:{showModal(){this.open=true}},
    manualPrompt:{}, manualLink:{}, manualField:{focus(){},select(){this.selected=true}},
    btnFullscreen:{addEventListener(_,fn){state.click=fn}}
  };
  const document = {
    getElementById:id=>elements[id],
    body:{appendChild(el){state.field=el}},
    createElement:()=>({style:{},focus(){},select(){this.selected=true},remove(){this.removed=true}}),
    execCommand(cmd){assert.equal(cmd,'copy'); state.commands++;return copyCommand},
    documentElement:{requestFullscreen:()=>Promise.reject(Error('denied'))}
  };
  const window = {navigator:{clipboard},location:{href:'https://example.invalid/game/'},open(){state.opened++}};
  window.self=window;
  window.top=embedded?{}:window;
  const context = {document,window,navigator:window.navigator,showMobileToast:m=>state.toasts.push(m)};
  vm.runInNewContext(source.slice(source.indexOf('  function showManualAction('),source.indexOf('  let _mobileToastEl'))+
    source.slice(source.indexOf('  const btnFullscreen ='),source.indexOf("  if ('serviceWorker' in navigator")),context);
  return {state, elements, document, copy:text=>context.copyText(text,()=>state.success++)};
}
test('modern clipboard, legacy command and denied copy give distinct outcomes',async()=>{
  const text = '🏆 First line\nSecond line';
  const modern=fixture({writeText:async value=>assert.equal(value,text)},false);
  await modern.copy(text);
  assert.equal(modern.state.success,1);
  assert.equal(modern.state.commands,0);
  const legacy=fixture(undefined,true);
  await legacy.copy(text);
  assert.equal(legacy.state.success,1);
  assert.ok(legacy.state.field.removed);
  for(const writeText of [()=>{throw Error('sync')},async()=>{throw Error('async')}]) {
    const denied=fixture({writeText},false);
    await denied.copy(text);
    assert.equal(denied.state.success,0);
    assert.equal(denied.elements.manualField.value,text);
    assert.ok(denied.elements.manualDialog.open && denied.elements.manualField.selected);
    assert.equal(denied.elements.manualLink.hidden,true);
  }
});
test('fullscreen rejection exposes a user-activated link in embeds and a hint outside',async()=>{
  for (const embedded of [false,true]) {
    const {state,elements,document}=fixture(undefined,false,embedded);
    state.click();
    await Promise.resolve();
    if (embedded) {
      assert.equal(elements.manualLink.href,'https://example.invalid/game/');
      assert.equal(elements.manualLink.hidden,false);
      assert.equal(elements.manualField.value,elements.manualLink.href);
      document.fullscreenEnabled=false;
      state.click();
      assert.equal(state.opened,1);
    } else assert.equal(state.toasts.length,1);
  }
});

