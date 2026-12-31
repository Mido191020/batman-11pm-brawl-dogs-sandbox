'use strict';

/**
 * Layer 3: Real-Code Targeted Mutation Gate (Petrović et al., IEEE TSE 2021).
 * Copies the ACTUAL repository files into an isolated temp workspace, injects
 * real high-signal faults one at a time, and verifies that the ACTUAL test
 * suites kill 100% of them. Zero fake toy fixtures.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

const ROOT = path.resolve(__dirname, '..');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

async function runNodeTest(cwd, suite, args = []) {
  try {
    await execFile(process.execPath, [suite, ...args], { cwd, timeout: 15000, maxBuffer: 256 * 1024 });
    return 0;
  } catch (error) {
    const stderr = error.stderr || '';
    const detected = /^AssertionError \[ERR_ASSERTION\]:/m.test(stderr)
      || (suite === 'tests/perf_static_budget.cjs'
        && stderr.startsWith('FAIL perf/static budget:') && stderr.includes('Found forbidden ctx.shadowBlur assignment'))
      || (suite === 'tests/fuzz_real_code.cjs' && /^RangeError: Safari IndexSizeError: source rect/m.test(stderr));
    if (error.code === 1 && !error.signal && !error.killed && detected) return 1;
    throw new Error(suite + ' aborted: ' + (error.signal || error.code) + '\n' + (stderr || error.message).slice(0, 1000));
  }
}
// The bugs of the 2026-12-29 audit, put back one at a time. Each one runs only its own group of tests.
const back = (id, group, from, to, file = 'index.html') => ({
  id, file, suite: 'tests/master_fixes.cjs', args: ['index.html', 'worker/src/index.js', group],
  mutate: src => src.replaceAll('\r', '').replace(from, () => to)
});
const MUTANTS = [
  back('PAY_TWICE', 'match end: a finished', "if (gameState === 'gameover') return;\n", ''),
  back('BORROWED_ROOF_SAVED', 'saved data: a story', 'pickedArena === null ? profile : { ...profile, arena: pickedArena }', 'profile'),
  back('SUIT_CACHE_GROWS', 'security: at most', 'byRim.size >= 12', 'byRim.size >= 1e9'),
  back('DIAGNOSTICS_PUBLIC', 'security: the diag', 'if (debugPage) window', 'window'),
  back('ONLINE_PAUSE', 'controls: one rule', "return gameState === 'playing' && !onlineMode;", "return gameState === 'playing';"),
  back('CTRL_SHORTCUTS', 'controls: the keys', '/^(Key[ACDEFJKLQSVWXZ]|', '/^('),
  back('OLD_PICTURES_AFTER_TAB', 'online: a guest who', '      clearGuestPlayback();\n      resetInputs();\n', ''),
  back('FX_ON_HOST', 'online: one function', "if (onlineRole !== 'guest' || !onlineMode", 'if (!onlineMode'),
  back('TIPS_ONLINE', 'tips:', "if (gameState !== 'playing' || onlineMode || introTimer > 0) {", "if (gameState !== 'playing' || introTimer > 0) {"),
  back('ONVO_ROOM_CODE', 'ONVO: in a', "sheet.classList.toggle('onvo-room', onvoRoom);", ''),
  back('RESIZE_EVERY_TIME', 'quality: a slow', "if (gameState === 'playing' && resizedThisMatch) return;", ''),
  back('NAMES_ON_NAMES', 'quality: name', 'if (top < otherTop + o.plateHeight && top + sprite.h > otherTop)', 'if (false)'),
  back('MUSIC_GONE_AFTER_MUTE', 'sound: music', 'if (!track || track.paused || localBgmMode !== kind)', 'if (!track)'),
  back('NO_FIGHT_MUSIC', 'sound: the fight', "const kind = inFight ? 'fight' : 'lobby';", "const kind = 'lobby';"),
  back('PAID_RING_IGNORED', 'shop: the Neon', "f.isPlayer && profile.flair.includes('parry_cyan')", 'false'),
  back('SUIT_LARGER_THAN_HITS', 'suits: they are', 'ctx.scale(f.facing * f.scale *', 'ctx.scale(1.16 * f.facing * f.scale *'),
  back('GRADIENT_EVERY_FRAME', 'suits: a fight', '      ctx.fillStyle = gloveCol;\n', '      ctx.fillStyle = ctx.createLinearGradient(0, 0, 1, 1);\n'),
  back('CATWOMAN_REPAINTED', 'suits: a fighter is', '? getRoseLayers() : null', '? null : null'),
  back('FLOOR_PICTURES_GROW', 'security: at most', 'kept.size >= 12', 'kept.size >= 1e9'),
  back('SOFT_LOBBY_HERO', 'suits: the lobby', '!isFlash && !f.closeUp &&', '!isFlash &&'),
  back('SOFT_LOBBY_CATWOMAN', 'suits: the lobby', '!flash && !f.closeUp &&', '!flash &&'),
  back('GHOST_FORGOTTEN', 'room server: a dead', 'Math.max(Number(m.lastSeenAt) || 0, this._seen?.get(s) || 0)', '(this._seen?.get(s) || 0)', 'worker/src/index.js'),
  back('TERMINAL_SNAPSHOT_SKIPPED', 'match end: the terminal', 'if (!last && onlineWs.bufferedAmount >= 8192)', 'if (onlineWs.bufferedAmount >= 8192)'),
  back('BAD_NUMERIC_OBJECT', 'saved data: a malformed object', "if (typeof v !== 'number' && typeof v !== 'string') return other;", ''),
  back('NARROW_LABEL_WIDTH', 'quality: unequal-width', 'o.plateHalfW + sprite.halfW', 'sprite.halfW * 2'),
  back('EARLY_GHOST_AFTER_WAKE', 'room server: a recent message', 'const grace = this._seen?.has(s) ? 0 : BrawlRoom.SEEN_SAVE_MS;', 'const grace = 0;', 'worker/src/index.js'),
  back('SEEN_EVERY_MESSAGE', 'room server: the time', 'SEEN_SAVE_MS = 10000', 'SEEN_SAVE_MS = 0', 'worker/src/index.js'),
  back('TRIM_UNCHECKED', 'room server: only', 'trim: cleanTrim(rawStyle.trim)', 'trim: String(rawStyle.trim || "").slice(0, 12)', 'worker/src/index.js'),
  {
    id: 'BOSS_CUE', file: 'index.html', suite: 'tests/phase4.cjs',
    mutate: src => src.replaceAll('\r', '').replace('} else if (f.isBoss) {\n      ctx.save();', '} if (f.isBoss) {\n      ctx.save();')
  },
  {
    id: 'PORTRAIT_CULL', file: 'index.html', suite: 'tests/phase3.cjs',
    mutate: src => src.replaceAll('\r', '').replace('const reach = halfView +', 'const reach = Infinity +')
  },
  {
    id: 'HUD_ROLE', file: 'index.html', suite: 'tests/phase3.cjs',
    mutate: src => src.replaceAll('\r', '').replace('ref.local !== !!f.isPlayer', 'false')
  },
  {
    id: 'RESET_TAP', file: 'index.html', suite: 'tests/phase2.cjs',
    mutate: src => src.replaceAll('\r', '').replace('lastTapDir = lastTapTime = 0;', 'lastTapTime = 0;')
  },
  {
    id: 'GUEST_CUT', file: 'index.html', suite: 'tests/phase2.cjs',
    mutate: src => src.replaceAll('\r', '').replace('ff.pendingJumpCut = step.shortHop', 'ff.pendingJumpCut = false')
  },
  {
    id: 'GUEST_SEND', file: 'index.html', suite: 'tests/phase2.cjs',
    mutate: src => src.replaceAll('\r', '').replace('catch (_) { return false; }\n    guestInputSeq', 'catch (_) {}\n    guestInputSeq')
  },
  {
    id: 'FROZEN_INPUT', file: 'index.html', suite: 'tests/phase2.cjs',
    mutate: src => src.replaceAll('\r', '').replace('if (hitstop > 0) {\n      hitstop -= dt;', 'if (hitstop > 0) { tickInputBuffer(inputBuffer, dt);\n      hitstop -= dt;')
  },
  {
    id: 'SHORT_HOP', file: 'index.html', suite: 'tests/phase2.cjs',
    mutate: src => src.replace(') f.vy *= 0.85', ') f.vy *= 0.68')
  },
  {
    id: 'GUEST_DRAG', file: 'index.html', suite: 'tests/phase2.cjs',
    mutate: src => src.replace('applyMovementDrag(ff, dt);', '')
  },
  {
    id: 'COWL_RADIUS', file: 'index.html', suite: 'tests/phase5.cjs',
    mutate: src => src.replace('9.0 : 9.8', '9.0 : 8.0')
  },
  {
    id: 'M1_SHADOW_BLUR_PERF',
    file: 'index.html',
    // Closes the real oracle gap found in tests/phase0.cjs!
    suite: 'tests/perf_static_budget.cjs',
    mutate(src) {
      const target = 'function drawArena() {';
      if (!src.includes(target)) throw new Error('Anchor not found: drawArena');
      return src.replace(target, `${target}\n    ctx.shadowBlur = 14;`);
    }
  },
  {
    id: 'M2_PAID_SUIT_GATE',
    file: 'index.html',
    suite: 'tests/phase0.cjs',
    mutate(src) {
      const re = /cost:\s*0/;
      if (!re.test(src)) throw new Error('Anchor not found: cost: 0');
      return src.replace(re, 'cost: 250');
    }
  },
  {
    id: 'M3_ROOFTOP_PLATFORM_REGRESSION',
    file: 'index.html',
    suite: 'tests/phase0.cjs',
    mutate(src) {
      const re = /platforms:\s*\[\]/;
      if (!re.test(src)) throw new Error('Anchor not found: platforms: []');
      return src.replace(re, 'platforms: [{x:120,y:320,w:140}]');
    }
  },
  {
    id: 'M4_EXTERNAL_CDN_URL',
    file: 'index.html',
    suite: 'tests/phase0.cjs',
    mutate(src) {
      const target = '</head>';
      if (!src.includes(target)) throw new Error('Anchor not found: </head>');
      return src.replace(target, '  <link rel="stylesheet" href="https://cdn.example.com/leak.css">\n</head>');
    }
  },
  {
    id: 'M5_GUEST_FORGE_MATCH_END',
    file: 'worker/src/index.js',
    suite: 'tests/relay.cjs',
    mutate(src) {
      const target1 = 'if ((msg.kind === "match_end" || msg.kind === "fx") && meta.role !== "host") return;';
      const target2 = 'if (meta.role !== "host" && !BrawlRoom.GUEST_EVENT_KINDS.has(msg.kind)) return;';
      if (!src.includes(target1) || !src.includes(target2)) throw new Error('Anchor not found: match_end host guard');
      return src.replace(target1, '// MUTATED: host guard removed').replace(target2, '// MUTATED: allowlist removed');
    }
  },
  {
    id: 'M6_WORKER_TIMER_LEAK',
    file: 'worker/src/index.js',
    suite: 'tests/phase0.cjs',
    mutate(src) {
      const target = 'export class BrawlRoom extends DurableObject {';
      if (!src.includes(target)) throw new Error('Anchor not found: BrawlRoom');
      return src.replace(target, `${target}\n  _leak() { setInterval(() => {}, 500); }`);
    }
  },
  {
    id: 'M7_SW_CACHE_INVITE_QUERY',
    file: 'sw.js',
    suite: 'tests/cache.cjs',
    mutate(src) {
      // Preserve fetch routing so the cache-size assertion observes the leaked key.
      const target = 'cache.put(key, copy)';
      return src.replace(target, 'cache.put(new URL(request.url).search ? request.url : key, copy)');
    }
  },
  {
    id: 'ROOM_LOSES_SEAT', file: 'worker/src/index.js', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('const resumePid = match && sid', 'const resumePid = false && sid')
  },
  {
    id: 'ROOM_WATCHER_HEARS_FX', file: 'worker/src/index.js', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('if (onlyPlaying && !(meta && meta.inMatch)) continue;', '')
  },
  {
    id: 'ROOM_KEEPS_GHOSTS', file: 'worker/src/index.js', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('now - last > BrawlRoom.GHOST_MS + grace', 'false')
  },
  {
    id: 'ROOM_WATCHER_AS_RIVAL', file: 'worker/src/index.js', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('stillPlaying < 2', 'remaining.length < 2')
  },
  {
    id: 'GUEST_RIVAL_STEPS', file: 'index.html', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('const k = (t - before.t) / (after.t - before.t);', 'const k = 1;')
  },
  {
    id: 'OFFLINE_WIN_CRASH', file: 'index.html', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('    let avenged = 0;\n', '')
  },
  {
    id: 'PAUSE_GONE_AFTER_LOBBY', file: 'index.html', suite: 'tests/ui_shell.cjs',
    mutate: src => src.replaceAll('\r', '').replace("    lobbyOverlay.classList.remove('hidden');\n    syncLobbyUI();", "    btnPause.classList.add('hidden');\n    lobbyOverlay.classList.remove('hidden');\n    syncLobbyUI();")
  },
  {
    id: 'MATCH_PICK_FORGOTTEN', file: 'index.html', suite: 'tests/ui_shell.cjs',
    mutate: src => src.replaceAll('\r', '').replace('selectedMode = lobbyMode; ', '')
  },
  {
    id: 'WRONG_KEY_LABEL', file: 'index.html', suite: 'tests/ui_shell.cjs',
    mutate: src => src.replaceAll('\r', '').replace('<kbd>Q</kbd>Surge', '<kbd>J</kbd>Surge')
  },
  {
    id: 'ROUND_GOAL_HIDDEN', file: 'index.html', suite: 'tests/ui_shell.cjs',
    mutate: src => src.replaceAll('\r', '').replace("showBanner(roundGoal || 'FIGHT!'", "showBanner('FIGHT!'")
  },
  {
    id: 'SCENE_PER_FRAME', file: 'index.html', suite: 'tests/online_rooms.cjs',
    mutate: src => src.replaceAll('\r', '').replace('old.scale === scale', 'false')
  },
  {
    id: 'M8_SAFARI_DECK_CROP_UNCLAMPED',
    file: 'index.html',
    suite: 'tests/fuzz_real_code.cjs',
    mutate(src) {
      const target = 'const sw = Math.min(aw, deckArtCanvas.width - sx);';
      if (!src.includes(target)) throw new Error('Anchor not found: deckArtCanvas sw clamp');
      return src.replace(target, 'const sw = aw;');
    }
  },
  {
    id: 'M9_4P_ALLOW_SOLO_START',
    file: 'worker/src/index.js',
    suite: 'tests/relay.cjs',
    mutate(src) {
      const target = 'if (liveSockets.length < 2 || liveSockets.length > BrawlRoom.MAX_ROOM_PLAYERS) return;';
      if (!src.includes(target)) throw new Error('Anchor not found: solo start guard');
      return src.replace(target, '// MUTATED: allow solo start');
    }
  },
  {
    id: 'M10_4P_SPOOF_INPUT_PID',
    file: 'worker/src/index.js',
    suite: 'tests/relay.cjs',
    mutate(src) {
      const target = 'hostWs.send(JSON.stringify({ ...msg, type: "input", pid: meta.pid }));';
      if (!src.includes(target)) throw new Error('Anchor not found: input pid stamp');
      return src.replace(target, 'hostWs.send(message);');
    }
  },
  {
    id: 'M11_GHOST_SOCKET_IN_ROOM_PLAYERS',
    file: 'worker/src/index.js',
    suite: 'tests/dst_room.cjs',
    mutate(src) {
      const target = 'if (meta && !meta.disconnected) players.push(BrawlRoom.formatPlayer(meta));';
      if (!src.includes(target)) throw new Error('Anchor not found: getRoomPlayers disconnected filter');
      return src.replace(target, 'if (meta) players.push(BrawlRoom.formatPlayer(meta));');
    }
  },
  {
    id: 'M12_ACK_BY_PID_IGNORED',
    file: 'index.html',
    suite: 'tests/client_4p_state.cjs',
    mutate(src) {
      const target = 'const perPid = snap.ackByPid;';
      if (!src.includes(target)) throw new Error('Anchor not found: per-pid ack lookup');
      return src.replace(target, 'const perPid = null;');
    }
  },
  {
    id: 'M13_4P_SUDDEN_DEATH_DISABLED',
    file: 'index.html',
    suite: 'tests/client_4p_state.cjs',
    mutate(src) {
      const target = 'if (roundStage >= 2 && sorted.length >= 2 && tiedLeaders.length >= 2 && !suddenDeath) {';
      if (!src.includes(target)) throw new Error('Anchor not found: sudden death condition');
      return src.replace(target, 'if (roundStage === 2 && sorted.length >= 2 && tiedLeaders.length >= 2 && !suddenDeath) {');
    }
  }
];

let killed = 0;
const survivors = [];
const pending = MUTANTS.slice();

async function runBatch() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'batman-mut-'));
  try {
    for (const rel of ['index.html', 'sw.js', 'manifest.json']) {
      fs.copyFileSync(path.join(ROOT, rel), path.join(tmpDir, rel));
    }
    for (const rel of ['worker/src', 'tests']) {
      copyDir(path.join(ROOT, rel), path.join(tmpDir, rel));
    }
    while (pending.length) {
      const m = pending.shift();
      const filePath = path.join(tmpDir, m.file);
      const original = fs.readFileSync(filePath, 'utf8');
      const mutated = m.mutate(original);
      if (mutated === original) {
        throw new Error(`Mutant ${m.id} produced no change in ${m.file}`);
      }
      fs.writeFileSync(filePath, mutated, 'utf8');
      try {
        const status = await runNodeTest(tmpDir, m.suite, m.args);
        if (status === 1) {
          killed++;
        } else {
          survivors.push({ id: m.id, file: m.file, suite: m.suite });
        }
      } finally {
        fs.writeFileSync(filePath, original, 'utf8');
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  // A real suite with a missing input exits 1 without testing any mutant.
  await require('node:assert/strict').rejects(
    runNodeTest(ROOT, 'tests/phase0.cjs', ['index.html/missing']),
    /aborted: 1[\s\S]*?(ENOENT|ENOTDIR)/
  );
  const count = Math.min(3, os.availableParallelism());
  const results = await Promise.allSettled(Array.from({length: count}, runBatch));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  if (survivors.length > 0) {
    console.error(`FAIL mutation gate: ${killed}/${MUTANTS.length} killed. Survivors:`, survivors);
    process.exit(1);
  }

  console.log(`PASS real-code mutation gate: ${killed}/${MUTANTS.length} real mutants killed (100% kill rate)`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
