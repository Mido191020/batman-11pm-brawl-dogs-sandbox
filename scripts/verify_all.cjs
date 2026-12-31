'use strict';

/**
 * Master 5-Layer Automated Verification Engine for The Real Batman — 11:00 PM Rooftop Brawl.
 * Runs all real repo Node VM tests, real-code deterministic fuzzer + DST room simulation,
 * real-code mutation gate, static performance/Safari guardrails, and diff-based PR risk review.
 *
 * Options:
 *   --no-browser     Skip optional Playwright suites even if Playwright is installed
 *   --repeat N       Run the full gate N times and fail on any flaky status change (default 1)
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT, 'logs');
const REPORT_PATH = path.join(LOGS_DIR, 'verify_report.json');

const CORE_NODE_SUITES = [
  'tests/phase0.cjs',
  'tests/phase2.cjs',
  'tests/phase3.cjs',
  'tests/phase4.cjs',
  'tests/phase5.cjs',
  'tests/cache.cjs',
  'tests/relay.cjs',
  'tests/online_rooms.cjs',
  'tests/ui_shell.cjs',
  'tests/review_fixes.cjs',
  'tests/client_4p_state.cjs',
  'tests/sudden_death.cjs',
  'tests/copy.cjs',
  'tests/effects.cjs',
  'tests/watchdog.cjs',
  'tests/onvo_clock_relay.cjs',
  'tests/master_fixes.cjs',
  'tests/dog_v2_guardrails.cjs'
];

const OPTIONAL_PLAYWRIGHT_SUITES = [
  'tests/gameplay.cjs',
  'tests/phase1.cjs',
  'tests/phase6.cjs',
  'tests/phase7.cjs',
  'tests/ui_screens.cjs',
  'tests/suit_silhouettes.cjs'
];

function parseRepeatCount(argv) {
  let raw = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repeat' && argv[i + 1] !== undefined) {
      raw = argv[i + 1];
      break;
    }
    if (argv[i].startsWith('--repeat=')) {
      raw = argv[i].slice('--repeat='.length);
      break;
    }
  }
  if (raw === null) return 1;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 10) {
    console.error(`Invalid --repeat value "${raw}" (expected integer 1-10)`);
    process.exit(2);
  }
  return n;
}

function hasPlaywright() {
  try {
    require.resolve('playwright', { paths: [ROOT] });
    return true;
  } catch (_) {
    return false;
  }
}

function runStep(layer, name, scriptRel, extraArgs = []) {
  const fullPath = path.join(ROOT, scriptRel);
  if (!fs.existsSync(fullPath)) {
    return { layer, name, script: scriptRel, status: 'FAIL', durationMs: 0, output: 'File not found' };
  }
  const t0 = Date.now();
  const res = spawnSync(process.execPath, [fullPath, ...extraArgs], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: layer === 'L1_BROWSER_E2E' ? 180000 : 60000
  });
  const durationMs = Date.now() - t0;
  const combined = ((res.stdout || '') + '\n' + (res.stderr || '')).trim();
  const ok = res.status === 0;
  return {
    layer,
    name,
    script: scriptRel,
    status: ok ? 'PASS' : 'FAIL',
    exitCode: res.status,
    durationMs,
    output: combined.split('\n').slice(-4).join(' | ')
  };
}

function runPipeline() {
  const results = [];

  results.push(runStep('L1_UNIT_VM', 'graph freshness', 'scripts/gen_graph.cjs', process.env.CI ? ['--check'] : []));
  // Layer 1: All real zero-dependency Node VM suites (+ optional Playwright E2E)
  for (const suite of CORE_NODE_SUITES) {
    results.push(runStep('L1_UNIT_VM', path.basename(suite), suite));
  }
  if (hasPlaywright() && !process.argv.includes('--no-browser')) {
    for (const suite of OPTIONAL_PLAYWRIGHT_SUITES) {
      results.push(runStep('L1_BROWSER_E2E', path.basename(suite), suite));
    }
  } else {
    results.push({
      layer: 'L1_BROWSER_E2E',
      name: 'playwright-suites',
      script: OPTIONAL_PLAYWRIGHT_SUITES.join(','),
      status: 'SKIP',
      durationMs: 0,
      output: `Playwright not installed (${OPTIONAL_PLAYWRIGHT_SUITES.length} browser E2E suites run automatically when playwright is present)`
    });
  }

  // Layer 2: Real-code deterministic fuzzer (2,200 trials) + DST room simulation (1,000 steps)
  results.push(runStep('L2_REAL_FUZZ', 'fuzz_real_code.cjs', 'tests/fuzz_real_code.cjs'));
  results.push(runStep('L2_REAL_FUZZ', 'dst_room.cjs', 'tests/dst_room.cjs'));

  // Layer 3: Real-code mutation gate (real faults, 100% kill target)
  results.push(runStep('L3_REAL_MUTATION', 'mutation_real_gate.cjs', 'tests/mutation_real_gate.cjs'));

  // Layer 4: Hot-loop perf, Safari & schema guardrails
  results.push(runStep('L4_PERF_STATIC', 'perf_static_budget.cjs', 'tests/perf_static_budget.cjs'));

  // Layer 5: Diff-based PR risk review
  results.push(runStep('L5_PR_DIFF_RISK', 'auto_pr_review.cjs', 'scripts/auto_pr_review.cjs'));

  return results;
}

function summarize(results) {
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const skipped = results.filter(r => r.status === 'SKIP').length;
  return { passed, failed, skipped, total: results.length };
}

function printRun(results, label) {
  if (label) console.log(`\n── ${label} ──`);
  for (const r of results) {
    const badge = r.status === 'PASS' ? '[PASS]' : r.status === 'SKIP' ? '[SKIP]' : '[FAIL]';
    console.log(`${badge} ${r.layer.padEnd(17)} ${r.name.padEnd(24)} (${r.durationMs}ms) ${r.output}`);
  }
}

const repeatCount = parseRepeatCount(process.argv);
const startedAt = new Date().toISOString();
const tStart = Date.now();
const runs = [];
const repeatSummary = [];

for (let i = 0; i < repeatCount; i++) {
  const runStart = Date.now();
  const results = runPipeline();
  const durationMs = Date.now() - runStart;
  const summary = summarize(results);
  runs.push({ results, summary, durationMs });
  repeatSummary.push({
    repeat: i + 1,
    durationMs,
    summary,
    statuses: results.map(r => ({ layer: r.layer, name: r.name, status: r.status, exitCode: r.exitCode ?? null }))
  });
  printRun(results, repeatCount > 1 ? `Run ${i + 1}/${repeatCount}` : null);
}

// Flakiness = any named step whose PASS/FAIL/SKIP status differs across identical runs.
const statusesByName = new Map();
for (const run of runs) {
  for (const r of run.results) {
    const key = `${r.layer}::${r.name}`;
    if (!statusesByName.has(key)) statusesByName.set(key, []);
    statusesByName.get(key).push(r.status);
  }
}
const flakySteps = [];
for (const [key, statuses] of statusesByName) {
  if (new Set(statuses).size > 1) {
    const [layer, name] = key.split('::');
    flakySteps.push({ layer, name, statuses });
  }
}

const last = runs[runs.length - 1];
const totalDurationMs = Date.now() - tStart;
const summary = {
  passed: last.summary.passed,
  failed: last.summary.failed,
  skipped: last.summary.skipped,
  total: last.summary.total,
  repeats: repeatCount,
  flaky: flakySteps.length,
  ok: last.summary.failed === 0 && flakySteps.length === 0
};

const report = {
  startedAt,
  nodeVersion: process.version,
  totalDurationMs,
  summary,
  flakySteps,
  repeatSummary,
  results: last.results
};

fs.mkdirSync(LOGS_DIR, { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(`\nTOTAL: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped in ${(totalDurationMs / 1000).toFixed(2)}s (repeat=${repeatCount}, flaky=${flakySteps.length})`);
if (flakySteps.length > 0) {
  for (const f of flakySteps) console.error(`  [FLAKY] ${f.layer} ${f.name}: ${f.statuses.join(' -> ')}`);
}
console.log(`Report written to: logs/verify_report.json`);

if (!summary.ok) process.exit(1);
