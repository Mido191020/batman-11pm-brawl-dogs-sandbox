'use strict';

/**
 * Deterministic 2-4P Sudden Death tie-break test against the REAL checkMatchEnd()
 * function extracted from index.html.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r/g, '');

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing function ${name}`);
  let depth = 0;
  let began = false;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') { depth++; began = true; }
    else if (src[i] === '}') {
      depth--;
      if (began && depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated function ${name}`);
}

function runCheck(fighters, opts = {}) {
  const state = {
    gameState: 'playing', // the end check only runs during a match
    onlineMode: true,
    onlineRole: 'host',
    selectedMode: 'tournament',
    storyActive: false,
    roundStage: opts.roundStage ?? 4,
    matchTime: opts.matchTime ?? 0,
    suddenDeath: opts.suddenDeath ?? false,
    arenaLeft: 110,
    arenaRight: 850,
    BASE_ARENA_LEFT: 110,
    BASE_ARENA_RIGHT: 850,
    fighters: fighters.map(f => ({ ...f })),
    playerStats: { hits: 0, parries: 0, kos: 0 },
    clashes: 0,
    banner: '',
    finished: null,
    sfxClash() { state.clashes++; },
    showBanner(text) { state.banner = text; },
    finishMatch(winner, reason) { state.finished = { winnerId: winner.id, reason }; }
  };
  const ctx = vm.createContext(state);
  vm.runInContext(extractFunction(html, 'checkMatchEnd'), ctx);
  ctx.checkMatchEnd();
  return state;
}

const mk = (id, stocks, damage, alive = true) => ({ id, name: id.toUpperCase(), stocks, damage, alive, isPlayer: id === 'p1' });

// 1. 2-way tie with 1 trailing alive and 1 already eliminated -> only p1 & p2 enter Sudden Death
{
  const s = runCheck([
    mk('p1', 2, 30, true),
    mk('p2', 2, 30, true),
    mk('p3', 1, 0, true),
    mk('p4', 0, 95, false)
  ]);
  assert.equal(s.suddenDeath, true);
  assert.equal(s.finished, null);
  assert.deepEqual(s.fighters.filter(f => f.alive).map(f => f.id), ['p1', 'p2']);
  assert.deepEqual(s.fighters.map(f => f.damage), [160, 160, 0, 95]);
  assert.equal(s.fighters[2].stocks, 0, 'lower-ranked alive fighter must be excluded from tie-break');
  assert.equal(s.fighters[3].alive, false, 'already-eliminated fighter must never be resurrected');
}

// 2. 3-way tie with 1 already eliminated -> all 3 tied leaders enter Sudden Death
{
  const s = runCheck([
    mk('p1', 1, 45, true),
    mk('p2', 1, 45, true),
    mk('p3', 1, 45, true),
    mk('p4', 0, 120, false)
  ]);
  assert.equal(s.suddenDeath, true);
  assert.deepEqual(s.fighters.filter(f => f.alive).map(f => f.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(s.fighters.map(f => f.damage), [160, 160, 160, 120]);
  assert.equal(s.fighters[3].alive, false);
}

// 3. 4-way tie -> all 4 leaders enter Sudden Death
{
  const s = runCheck([
    mk('p1', 2, 0, true),
    mk('p2', 2, 0, true),
    mk('p3', 2, 0, true),
    mk('p4', 2, 0, true)
  ]);
  assert.equal(s.suddenDeath, true);
  assert.deepEqual(s.fighters.filter(f => f.alive).map(f => f.id), ['p1', 'p2', 'p3', 'p4']);
  assert.deepEqual(s.fighters.map(f => f.damage), [160, 160, 160, 160]);
}

// 4. Same stocks, strictly lower damage -> clear winner, NO Sudden Death
{
  const s = runCheck([
    mk('p1', 2, 20, true),
    mk('p2', 2, 55, true),
    mk('p3', 2, 80, true),
    mk('p4', 1, 0, true)
  ]);
  assert.equal(s.suddenDeath, false);
  assert.equal(s.finished?.winnerId, 'p1');
}

// 5. Higher stocks wins regardless of higher damage -> NO Sudden Death
{
  const s = runCheck([
    mk('p1', 2, 110, true),
    mk('p2', 1, 0, true),
    mk('p3', 1, 0, true)
  ]);
  assert.equal(s.suddenDeath, false);
  assert.equal(s.finished?.winnerId, 'p1');
}

console.log('PASS sudden_death: 2-way, 3-way, 4-way ties, non-tied exclusion, non-resurrection, and clear-leader ranking');
