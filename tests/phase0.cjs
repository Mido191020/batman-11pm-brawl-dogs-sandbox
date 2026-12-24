// Run from the project root using Node. No network or installed packages required.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const read = file => readFileSync(file, 'utf8');
const html = read(process.argv[2] || 'index.html');
const worker = read('worker/src/index.js');
const client = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n');
assert(client.includes('window.__BATMAN_ENGINE__'));
for (const code of [client, read('sw.js'), worker]) {
  const mode = code === worker ? 'module' : 'commonjs';
  execFileSync(process.execPath, ['--check', '--input-type=' + mode], {input: code});
}
assert(JSON.parse(read('manifest.json')).icons.length);
assert.doesNotMatch(worker, /\bset(?:Interval|Timeout)\s*\(/);
assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org\/)/i);
assert.doesNotMatch(html, /<(?:script|img)[^>]+src=["']\/\//i);
assert.doesNotMatch(client, /hudFighters\.innerHTML\s*=/);
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
for (const [,id] of client.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) assert(ids.has(id), id);
function rows(source, table) {
  const start = source.indexOf('const ' + table + ' = [');
  assert(start >= 0);
  return source.slice(start, source.indexOf('\n  ];', start)).split(/\bid:\s*'/).slice(1);
}
function checkRoster(source) {
  const suits = rows(source, 'COSTUMES');
  assert.deepEqual(suits.map(s => s.split("'")[0]).sort(),
    'batgirl batwoman catwoman crimson cyber dark89 rose_shadow stealth vigilante'.split(' '));
  for (const suit of suits) assert.match(suit, /\bcost:\s*0,\s*crownsReq:\s*0,/);
  const arenas = rows(source, 'ARENAS');
  assert.deepEqual(arenas.map(a => a.split("'")[0]).sort(), ['gotham_tower','neon_helipad','storm_spire']);
  for (const arena of arenas) assert.match(arena, /platforms:\s*\[\],\s*vents:\s*\[\]/);
}
checkRoster(client);
assert.throws(() => checkRoster(client.replace('cost: 0,','cost: 1,')));
assert.throws(() => checkRoster(client.replace('vents: []','vents: [1]')));
const keys = {jump:'ArrowUp KeyW', punch:'Space KeyJ KeyZ Enter', dash:'KeyV ShiftLeft ShiftRight',
  parry:'KeyK KeyX', batarang:'KeyE KeyL KeyC', surge:'KeyQ'};
for (const [action, codes] of Object.entries(keys)) {
  const handlers = client.split('\n').filter(s => s.includes("queueInput('" + action + "')"));
  for (const key of codes.split(' ')) assert(handlers.some(s => s.includes("'" + key + "'")), key);
}
assert.match(client, /button === 0\) queueInput\('punch'\)/);
assert.match(client, /button === 2\) queueInput\('parry'\)/);
console.log('PASS syntax, offline assets, DOM ids, HUD, worker timers, roster, arenas, bindings, mutation controls');
