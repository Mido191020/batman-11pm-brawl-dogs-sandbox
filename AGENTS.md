# AGENTS.md — The Real Batman: 11:00 PM Rooftop Brawl

Single-file offline game (`index.html`) + Cloudflare Worker relay (`worker/src/index.js`) + service worker (`sw.js`).
Everything must stay zero-CDN and run from real production files — never toy copies.

## Sprint workflow

Start with [Handoff](Handoff.md). Check the active sprint in [Implementation](Implementation.md), then read its rows in [Security issues](Security_issues.md) and [Test scenarios](Test_scenarios.md). Verify the branch and working tree before relying on prior evidence.

Plan the scope, risks and acceptance tests before coding. Implement one sprint at a time. Review the diff and test results separately. Update the handoff at each stop, including blockers, skips and one next action. Keep sprint IDs aligned across the four files.

Use [the generated code graph](docs/CODE_GRAPH.md) to locate relevant code. Local verification regenerates it. Include graph changes with the source because CI checks freshness.

## Evidence for substantial tasks

Apply the evidence workflow in [Implementation](Implementation.md) to new sprints. Name the player outcome, the easy-to-miss failure, the raw observation, the decision threshold and an independent check before implementation. Keep routine fixes proportional. Do not broaden the task merely to add tests.

For game QA use the [OpenCode playtest assignment](docs/OPENCODE_QA.md). Separate local simulations, live private rooms, automated Chrome observations and human play. Never start live traffic from CI or a standard local review. Keep load campaigns local unless a separate staging target is explicitly approved.

## One-Command Gate

```sh
node scripts/verify_all.cjs            # 5-layer gate, must exit 0
node scripts/verify_all.cjs --repeat 3 # flakiness check (same status on all 3 runs)
```

`logs/verify_report.json` stores the machine-readable verdict. A run is green only when:
exit code `0`, `failed: 0`, `flaky: 0`, `100%` real mutant kill rate, and `P0=0, P1=0`.

## Layers

| Layer | What it proves | Key files |
| --- | --- | --- |
| `L1_UNIT_VM` | Real client/worker/SW code passes behavior + schema tests | `tests/*.cjs` |
| `L1_BROWSER_E2E` | Optional Playwright smoke (skipped when not installed) | `tests/gameplay.cjs`, `phase1/6/7.cjs` |
| `L2_REAL_FUZZ` | 2,200 hostile fuzz trials + 1,000-step seeded DST room simulation | `tests/fuzz_real_code.cjs`, `tests/dst_room.cjs` |
| `L3_REAL_MUTATION` | Real faults injected into real files are 100% killed | `tests/mutation_real_gate.cjs` |
| `L4_PERF_STATIC` | Perf, Safari, and schema guardrails | `tests/perf_static_budget.cjs` |
| `L5_PR_DIFF_RISK` | Diff-scoped P0 blockers with scanner self-test | `scripts/auto_pr_review.cjs` |

## Safe Change Protocol

1. Run `node scripts/verify_all.cjs` BEFORE editing; confirm clean baseline (`failed: 0`, `P0=0`).
2. Read the relevant spec/invariants BEFORE reading the diff (anti-anchoring).
3. Fix the root cause with the smallest possible diff; no drive-by refactors.
4. For every real bug add a failing regression test (confirm RED), apply the fix (GREEN), and add a real mutant proving the test kills the bug.
5. Run `node scripts/verify_all.cjs` AFTER editing; never claim done unless exit code `0`, `0 failed`, `100%` mutant kill rate, and `P0=0`.

## Hard Rules

- Never weaken, delete, or skip a test to make the gate green.
- Never re-implement production logic inside tests; load real `index.html`, `worker/src/index.js`, and `sw.js`.
- Keep `index.html` zero-CDN and free of `ctx.shadowBlur`; keep the worker free of timers and `msg.pid` trust.
- Preserve canonical schema names (`rematch_req`, not `rematch_ready`) and the 2–4P room invariants.
- Do not touch `main`; work on feature branches only.

## Git Pre-Push Hook

```sh
node scripts/install_hooks.cjs   # sets core.hooksPath=.githooks
```

`.githooks/pre-push` runs the full gate automatically and aborts the push on any failure.

## Manual-Only Checks

- Sustained foreground browser FPS and physical iOS/Android touch ergonomics (see `logs/phase-10.md`).
- Live Cloudflare edge WAN behavior with `wrangler dev` / deployed worker.
