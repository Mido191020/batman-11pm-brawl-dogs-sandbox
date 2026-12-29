'use strict';

/**
 * Menu behaviour that needs no browser, executed against the ACTUAL code in index.html.
 *
 * Covers:
 *  - Pause is there for the next fight after a trip to the lobby, also in Story
 *  - Fight starts the match picked in the lobby, even after Story or an online match
 *  - every key named on screen does what its label says
 *  - the goal of each round is what players read when the countdown ends
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(path.resolve(__dirname, '..'), 'index.html'), 'utf8').replace(/\r/g, '');
function between(from, to) {
  const a = html.indexOf(from), b = html.indexOf(to, a + 1);
  if (a < 0 || b < 0) throw new Error(`Missing block: ${from} -> ${to}`);
  return html.slice(a, b);
}
const noop = () => {};
const makeNode = () => {
  const names = new Set();
  const heard = {};
  return {
    names, textContent: '', dataset: {}, setAttribute: noop,
    classList: { add: n => names.add(n), remove: n => names.delete(n), contains: n => names.has(n), toggle: (n, on) => { on ? names.add(n) : names.delete(n); } },
    addEventListener: (type, fn) => { heard[type] = fn; }, click: () => heard.click()
  };
};
const nodes = {};
const byId = id => nodes[id] || (nodes[id] = makeNode());

// ------------------------------------------------- the way back to the lobby
{
  const env = {
    document: { body: makeNode(), getElementById: byId }, clearTimeout: noop, profile: {},
    WORLD_W: 1000, BASE_ARENA_LEFT: 110, BASE_ARENA_RIGHT: 890,
    onlineRoomCode: null, onlineMode: false, onlineWs: null, storyClashTimer: null, storyActive: false, returnArena: noop,
    resetInputs: noop, syncLobbyUI: noop, rebuildArenaVisuals: noop, saveProfile: noop, closeOnlineRoom: noop, endOnlineMatchView: noop
  };
  for (const id of ['btnPause', 'hudTop', 'touchControls', 'pauseOverlay', 'transitionOverlay', 'endOverlay', 'lobbyOverlay']) env[id] = byId(id);
  byId('lobbyOverlay').classList.add('hidden');
  const goToLobby = vm.runInNewContext(`${between('  function goToLobby(keepRoom) {', "  btnStartGame.addEventListener('click'")}\ngoToLobby`, env);
  goToLobby();
  assert.equal(byId('lobbyOverlay').names.has('hidden'), false, 'the lobby must open');
  assert.equal(byId('btnPause').names.has('hidden'), false, 'Pause must be ready for the next fight, whatever starts it');
  console.log('PASS Pause stays available after a trip to the lobby');
}

// ------------------------------------------------- the match picked in the lobby
{
  const started = [];
  const env = {
    selectedMode: 'tournament', storyActive: false, storyBossPhase2: false, lastWasStory: false,
    modeTournamentBtn: byId('modeTournament'), modeBossBtn: byId('modeBoss'), btnStartGame: byId('btnStartGame'), btnPause: byId('btnPause'),
    syncMatchSetupUI: noop, sfxBeep: noop
  };
  env.startMatch = stage => started.push([env.selectedMode, stage]);
  const line = html.split('\n').find(l => l.includes("btnStartGame.addEventListener('click'"));
  vm.runInNewContext(`${between('  let lobbyMode =', '  // --- DPR-capped Resize')}\n${line}`, env);
  byId('modeBoss').click();
  env.selectedMode = 'tournament'; // Story and online matches set this themselves
  byId('btnStartGame').click();
  byId('modeTournament').click();
  byId('btnStartGame').click();
  assert.deepEqual(started, [['boss', 1], ['tournament', 1]], 'Fight must start the match shown in the lobby');
  console.log('PASS Fight starts the match picked in the lobby');
}

// ------------------------------------------------- keys named on screen
{
  const CODES = { '↑': 'ArrowUp', W: 'KeyW', Space: 'Space', J: 'KeyJ', Ctrl: 'ControlLeft', K: 'KeyK', Shift: 'ShiftLeft', V: 'KeyV', E: 'KeyE', Alt: 'AltLeft', Q: 'KeyQ' };
  const ACTIONS = { Jump: 'jump', Hit: 'punch', Block: 'parry', Dash: 'dash', Throw: 'batarang', Surge: 'surge' };
  const handlers = between("  window.addEventListener('keydown', (e) => {\n    const code = e.code;", "  canvas.addEventListener('mousedown'").split('\n');
  const labels = [];
  for (const m of between('<div class="desktop-hotkeys-bar">', '</div>').matchAll(/<kbd>([^<]+)<\/kbd>(\w+)/g)) labels.push([m[2], m[1]]);
  for (const m of between('<div class="moves">', '<div id="transitionOverlay"').matchAll(/<b>(\w+)((?:<kbd>[^<]+<\/kbd>)+)<\/b>/g)) {
    for (const k of m[2].matchAll(/<kbd>([^<]+)<\/kbd>/g)) labels.push([m[1], k[1]]);
  }
  let checked = 0;
  for (const [name, key] of labels) {
    if (name === 'Move') continue;
    assert(CODES[key] && ACTIONS[name], `unknown label ${name} ${key}`);
    const line = handlers.find(l => l.includes(`'${CODES[key]}'`) && l.includes('queueInput('));
    assert(line && line.includes(`queueInput('${ACTIONS[name]}')`), `the screen says ${key} is ${name}, the game disagrees`);
    checked++;
  }
  assert(checked >= 17, `only ${checked} key labels found`);
  console.log(`PASS ${checked} key labels match the real keys`);
}

// ------------------------------------------------- the goal after the countdown
{
  const said = [];
  const env = { introTimer: 0.01, lastBeepSec: 1, roundGoal: 'Knock them off', sfxBeep: noop, showBanner: text => said.push(text) };
  vm.runInNewContext(`(() => { const dt = 0.02;\n${between('    if (introTimer > 0) {\n      introTimer -= dt;', '    if (comboTimer > 0) {')} })()`, env);
  assert.deepEqual(said, ['Knock them off'], 'players must read the goal when the fight opens');
  console.log('PASS the goal of the round shows when the fight opens');
}
