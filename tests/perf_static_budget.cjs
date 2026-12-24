'use strict';

/**
 * Layer 4: Deterministic Hot-Loop Performance, Safari/Mobile & Schema Guardrails
 * Checks real index.html, worker/src/index.js, and sw.js against hard-won
 * Phase 08 regressions without false positives.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const worker = fs.readFileSync(path.join(ROOT, 'worker/src/index.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

const checks = [];
function check(name, fn) {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (err) {
    checks.push({ name, ok: false, error: err.message });
  }
}

// 1. Zero ctx.shadowBlur in index.html
check('zero_shadowBlur', () => {
  assert.ok(!/ctx\.shadowBlur\s*=/.test(html), 'Found forbidden ctx.shadowBlur assignment');
});

// 2. Zero Safari-unsafe font-weight: 1000
check('safari_safe_font_weight', () => {
  assert.ok(!/font-weight\s*:\s*1000\b/.test(html) && !/font\s*:\s*1000\b/.test(html),
    'Found font-weight 1000 (use <= 900 for Safari)');
});

// 3. Pooled particle loop avoids per-particle ctx.save()/ctx.restore()
check('particle_loop_no_per_item_save', () => {
  const m = html.match(/for\s*\(\s*let\s+i\s*=\s*0;\s*i\s*<\s*particleCount;\s*i\+\+\s*\)\s*\{[\s\S]*?ctx\.restore\(\);/);
  assert.ok(m, 'Could not locate pooled particle render loop (particleCount)');
  const loopBody = m[0];
  assert.ok(!/ctx\.save\(\)/.test(loopBody), 'Per-particle ctx.save() found inside particle loop');
  assert.ok(/setTransform\(baseT\)/.test(loopBody), 'Expected ctx.setTransform(baseT) batch reset in particle loop');
});

// 4. Safari deckArtCanvas drawImage source rect clamped
check('safari_deckArtCanvas_clamp', () => {
  assert.ok(/const\s+sx\s*=\s*Math\.max\(0,\s*arenaLeft\s*-\s*BASE_ARENA_LEFT\)/.test(html),
    'Missing sx >= 0 clamp for deckArtCanvas');
  assert.ok(/const\s+sw\s*=\s*Math\.min\(aw,\s*deckArtCanvas\.width\s*-\s*sx\)/.test(html),
    'Missing sw <= deckArtCanvas.width - sx clamp for deckArtCanvas');
});

// 5. Suit cache width >= 48 * 3 (prevents gauntlet clipping)
check('suit_cache_width_min_48', () => {
  const m = html.match(/function\s+getSuitLayers[\s\S]{0,400}?surface\.width\s*=\s*(\d+)\s*\*\s*3/);
  assert.ok(m, 'Could not locate getSuitLayers surface.width');
  assert.ok(Number(m[1]) >= 48, `getSuitLayers width ${m[1]} < 48`);
});

// 6. #clashRight clip-path aligned with scaleX(-1)
check('clashRight_diagonal_alignment', () => {
  assert.ok(/#clashRight\s*\{[^}]*scaleX\(-1\)[^}]*polygon\(0 0,\s*81% 0,\s*100% 100%,\s*0 100%\)/.test(html),
    '#clashRight clip-path does not match aligned diagonal with scaleX(-1)');
});

// 7. Worker canonical schema: batStyle (ears/emblem/trim) & no broken rematch_ready typo
check('worker_canonical_schema', () => {
  assert.ok(worker.includes('rawStyle.ears') && worker.includes('rawStyle.emblem') && worker.includes('rawStyle.trim'),
    'worker/src/index.js missing canonical batStyle keys (ears, emblem, trim)');
  assert.ok(!worker.includes('rematch_ready'),
    'Found wrong event kind "rematch_ready" in worker (canonical client event is "rematch_req")');
});

// 8. sw.js avoids response.type === 'basic' Node/test trap
check('sw_no_basic_type_trap', () => {
  assert.ok(!/response\.type\s*===\s*['"]basic['"]/.test(sw),
    'sw.js uses response.type === "basic" which breaks Node Response (type === "default"); use !== "opaque" && !== "error"');
});

const failed = checks.filter(c => !c.ok);
if (failed.length > 0) {
  console.error('FAIL perf/static budget:', failed);
  process.exit(1);
}

console.log(`PASS perf/static budget: ${checks.length}/${checks.length} guardrails verified`);
