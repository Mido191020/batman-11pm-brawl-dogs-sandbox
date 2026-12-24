'use strict';

/**
 * Layer 5: Smart Diff-Based PR Risk Scanner.
 * Scans only newly added lines (+) against the base ref (default: origin/main),
 * flagging real P0 blockers and P1 warnings without false-failing on safe legacy code.
 */

const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const RUNTIME_FILES = /^(index\.html|worker\/src\/index\.js|sw\.js)$/;

const P0_RULES = [
  {
    id: 'EXTERNAL_CDN_URL',
    files: /^index\.html$/,
    // Only the SVG XML namespace is allowed; no CDNs, fonts, images, or localhost URLs.
    test: (line) => /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(line),
    msg: 'External http(s) URL added to zero-CDN index.html'
  },
  {
    id: 'FORBIDDEN_SHADOW_BLUR',
    files: /^index\.html$/,
    test: (line) => /ctx\.shadowBlur/.test(line),
    msg: 'ctx.shadowBlur reference added (60fps mobile perf invariant violation)'
  },
  {
    id: 'WORKER_TIMER_FORBIDDEN',
    files: /^worker\/src\/index\.js$/,
    test: (line) => /\b(setTimeout|setInterval)\s*\(/.test(line),
    msg: 'Timer added to worker/src/index.js (Durable Object hibernation invariant violation)'
  },
  {
    id: 'SW_BASIC_RESPONSE_TRAP',
    files: /^sw\.js$/,
    test: (line) => /response\.type\s*===\s*['"]basic['"]/.test(line),
    msg: 'response.type === "basic" breaks Node tests/cache.cjs (use !== "opaque" && !== "error")'
  },
  {
    id: 'WRONG_REMATCH_EVENT_KIND',
    files: /^(worker\/src\/index\.js|index\.html)$/,
    test: (line) => /rematch_ready/.test(line),
    msg: 'Schema drift: "rematch_ready" used instead of canonical "rematch_req"'
  },
  {
    id: 'ROOFTOP_PLATFORMS_ADDED',
    files: /^index\.html$/,
    test: (line) => /platforms\s*:\s*\[[^\]]+\]/.test(line),
    msg: 'Non-empty rooftop platforms added (flat rooftop invariant violation)'
  },
  {
    id: 'DYNAMIC_EVAL_OR_FUNCTION',
    files: RUNTIME_FILES,
    test: (line) => /\b(eval|new\s+Function)\s*\(/.test(line),
    msg: 'Dynamic eval/new Function added to runtime code (CSP & security blocker)'
  },
  {
    id: 'FORBIDDEN_INNER_HTML',
    files: RUNTIME_FILES,
    test: (line) => /\.innerHTML\s*=/.test(line) && !/STORY_CHAPTERS\.map/.test(line),
    msg: 'innerHTML assignment added — build DOM with textContent/createElement (untrusted input XSS risk)'
  },
  {
    id: 'WORKER_MSG_PID_TRUST',
    files: /^worker\/src\/index\.js$/,
    test: (line) => /\bmsg\s*(?:\.\s*pid\b|\[\s*['"]pid['"]\s*\])/.test(line),
    msg: 'Untrusted msg.pid used in worker; stamp sender pid from socket attachment (meta.pid) instead'
  },
  {
    id: 'WORKER_RAW_SOCKET_LOOP',
    files: /^worker\/src\/index\.js$/,
    test: (line) => /for\s*\(\s*(?:const|let|var)\s+\w+\s+of\s+(?:this\.)?ctx\.getWebSockets\(\)\s*\)/.test(line),
    msg: 'Unfiltered loop over getWebSockets() added — pre-filter live sockets with !m.disconnected'
  },
  {
    id: 'WORKER_UNFILTERED_SOCKET_ITERATION',
    files: /^worker\/src\/index\.js$/,
    test: (line) => /getWebSockets\(\)\s*\.\s*(?:forEach|map|reduce)\s*\(/.test(line) && !/disconnected/.test(line),
    msg: 'getWebSockets().forEach/map/reduce added without a !disconnected live-socket filter'
  }
];

const P1_RULES = [
  {
    id: 'SAFARI_FONT_WEIGHT_1000',
    files: /^index\.html$/,
    test: (line) => /font(-weight)?\s*:\s*1000\b/.test(line),
    msg: 'font-weight 1000 is Safari-unsafe; use 900'
  }
];

function matchRules(rules, file, line) {
  return rules.filter((r) => r.files.test(file) && r.test(line));
}

// Anti-Goodhart guard: prove the P0 scanner itself catches each forbidden pattern
// and does NOT flag the known-safe production patterns on every run.
function selfTestRules() {
  const mustBlock = [
    ['index.html', '<link rel="stylesheet" href="https://cdn.example.com/leak.css">', 'EXTERNAL_CDN_URL'],
    ['index.html', '<img src="http://localhost:8080/x.png">', 'EXTERNAL_CDN_URL'],
    ['index.html', 'ctx.shadowBlur = 14;', 'FORBIDDEN_SHADOW_BLUR'],
    ['index.html', 'if (ctx.shadowBlur) {}', 'FORBIDDEN_SHADOW_BLUR'],
    ['worker/src/index.js', 'setTimeout(() => {}, 500);', 'WORKER_TIMER_FORBIDDEN'],
    ['worker/src/index.js', 'setInterval(tick, 100);', 'WORKER_TIMER_FORBIDDEN'],
    ['worker/src/index.js', 'const pid = msg.pid || "p2";', 'WORKER_MSG_PID_TRUST'],
    ['worker/src/index.js', 'const pid = msg["pid"];', 'WORKER_MSG_PID_TRUST'],
    ['worker/src/index.js', 'for (const s of this.ctx.getWebSockets()) {', 'WORKER_RAW_SOCKET_LOOP'],
    ['worker/src/index.js', 'this.ctx.getWebSockets().forEach((s) => s.send(raw));', 'WORKER_UNFILTERED_SOCKET_ITERATION'],
    ['sw.js', "if (response.type === 'basic') return;", 'SW_BASIC_RESPONSE_TRAP'],
    ['worker/src/index.js', 'if (kind === "rematch_ready") return;', 'WRONG_REMATCH_EVENT_KIND'],
    ['index.html', 'el.innerHTML = userInput;', 'FORBIDDEN_INNER_HTML'],
    ['worker/src/index.js', 'el.innerHTML = data;', 'FORBIDDEN_INNER_HTML'],
    ['index.html', 'eval(userInput);', 'DYNAMIC_EVAL_OR_FUNCTION'],
    ['index.html', 'const f = new Function("return 1");', 'DYNAMIC_EVAL_OR_FUNCTION'],
    ['index.html', 'platforms: [{ x: 120, y: 320, w: 140 }]', 'ROOFTOP_PLATFORMS_ADDED']
  ];
  const mustAllow = [
    ['index.html', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">'],
    ['index.html', 'list.innerHTML = STORY_CHAPTERS.map(c => `<b>${c.title}</b>`).join("");'],
    ['worker/src/index.js', 'const live = this.ctx.getWebSockets().filter((s) => !s.deserializeAttachment().disconnected);'],
    ['worker/src/index.js', 'for (const s of this.ctx.getWebSockets().filter(isLive)) s.send(raw);'],
    ['worker/src/index.js', 'if (meta && !meta.disconnected) players.push(BrawlRoom.formatPlayer(meta));'],
    ['worker/src/index.js', 'hostWs.send(JSON.stringify({ ...msg, type: "input", pid: meta.pid }));'],
    ['worker/src/index.js', 'if (kind === "rematch_req") broadcast();'],
    ['sw.js', "if (response.type !== 'opaque' && response.type !== 'error') cache.put(req, res);"]
  ];

  for (const [file, line, expected] of mustBlock) {
    const ids = matchRules(P0_RULES, file, line).map((r) => r.id);
    if (!ids.includes(expected)) {
      throw new Error(`Rule self-test failed: expected P0 ${expected} to block ${file}: ${line}`);
    }
  }
  for (const [file, line] of mustAllow) {
    const hits = matchRules(P0_RULES, file, line).map((r) => r.id);
    if (hits.length > 0) {
      throw new Error(`Rule self-test failed: safe line flagged as P0 (${hits.join(',')}) in ${file}: ${line}`);
    }
  }
}

selfTestRules();

function resolveBaseRef() {
  const idx = process.argv.indexOf('--base');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  for (const candidate of ['origin/main', 'main', 'HEAD~1']) {
    try {
      git(['rev-parse', '--verify', candidate]);
      return candidate;
    } catch (_) {}
  }
  return null;
}

const baseRef = resolveBaseRef();
let diffText = '';
if (baseRef) {
  try {
    diffText = git(['diff', '--unified=0', `${baseRef}...HEAD`]);
  } catch (_) {
    try {
      diffText = git(['diff', '--unified=0', baseRef]);
    } catch (_) {
      diffText = '';
    }
  }
}

// Also include unstaged/staged working-tree edits if running locally
try {
  const localDiff = git(['diff', '--unified=0', 'HEAD']);
  if (localDiff) diffText += '\n' + localDiff;
} catch (_) {}

const findings = { p0: [], p1: [], filesChanged: new Set(), addedLines: 0 };

let currentFile = null;
for (const rawLine of diffText.split('\n')) {
  if (rawLine.startsWith('+++ b/')) {
    currentFile = rawLine.slice(6).trim();
    findings.filesChanged.add(currentFile);
    continue;
  }
  if (!currentFile || !rawLine.startsWith('+') || rawLine.startsWith('+++')) continue;
  const line = rawLine.slice(1);
  findings.addedLines++;

  for (const r of matchRules(P0_RULES, currentFile, line)) {
    findings.p0.push({ rule: r.id, file: currentFile, msg: r.msg, sample: line.trim().slice(0, 100) });
  }
  for (const r of matchRules(P1_RULES, currentFile, line)) {
    findings.p1.push({ rule: r.id, file: currentFile, msg: r.msg, sample: line.trim().slice(0, 100) });
  }
}

const summary = {
  baseRef: baseRef || 'none',
  filesChanged: findings.filesChanged.size,
  addedLines: findings.addedLines,
  p0Count: findings.p0.length,
  p1Count: findings.p1.length,
  p0: findings.p0,
  p1: findings.p1
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(
    `PR review (${summary.baseRef}): ${summary.filesChanged} files, +${summary.addedLines} lines | P0=${summary.p0Count}, P1=${summary.p1Count}`
  );
  for (const item of summary.p0) console.error(`  [P0] ${item.rule} (${item.file}): ${item.msg} | ${item.sample}`);
  for (const item of summary.p1) console.warn(`  [P1] ${item.rule} (${item.file}): ${item.msg} | ${item.sample}`);
}

if (summary.p0Count > 0) process.exit(1);
