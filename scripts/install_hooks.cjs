'use strict';

/**
 * Installs the repository's tracked Git hooks (.githooks/pre-push) by setting
 * core.hooksPath. Safe to re-run; no network or global configuration changes.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const HOOKS_DIR = path.join(ROOT, '.githooks');
const PRE_PUSH = path.join(HOOKS_DIR, 'pre-push');

if (!fs.existsSync(PRE_PUSH)) {
  console.error(`Missing hook file: ${PRE_PUSH}`);
  process.exit(1);
}

if (process.platform !== 'win32') {
  try { fs.chmodSync(PRE_PUSH, 0o755); } catch (_) {}
}

const result = spawnSync('git', ['config', 'core.hooksPath', '.githooks'], {
  cwd: ROOT,
  stdio: 'inherit'
});

if (result.status !== 0) {
  console.error('Failed to set core.hooksPath=.githooks');
  process.exit(result.status || 1);
}

console.log('Installed Git pre-push verification hook (core.hooksPath=.githooks).');
console.log('Every `git push` now runs `node scripts/verify_all.cjs` and blocks on failure.');
