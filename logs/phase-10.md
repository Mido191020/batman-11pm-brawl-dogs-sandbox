# Phase 10 — DST Room Chaos, 4P Client Invariants, Per-Pid Ack/Sudden-Death Fixes & Unbreakable Gate

## Branch & Base
- Branch: `agy/09-verify-and-4p`
- Base: `origin/main` (`306a9fc`), previous branch HEAD `0482501`
- `main`: **untouched**

## Commits
1. `226a414` — `feat(verify): add DST room sim, 4P client invariants, ack/SD fixes and pre-push gate`
   - Added `tests/dst_room.cjs` (Layer 2): 1,000 seeded chaotic steps against the real `BrawlRoom` in `worker/src/index.js`. Simulates joins, full/late-join rejections, profile updates, spoofed input `pid`, host `start`/`state`, guest allowlisted vs forged `event` kinds, duplicate `webSocketError`+`webSocketClose`, repeated disconnects, malformed JSON, pings and oversized payloads (>4096B). Checks invariants after every step: `liveSeats <= 4`, `liveHosts <= 1`, unique live pids, `getRoomPlayers()` never leaks disconnected sockets, active match requires `>=2` live seats + one live host, no forged `start`/`state`/`input`/event fields, no non-allowlisted guest event reaches peers, duplicate disconnect is idempotent. Failing seed prints `DST_SEED=<seed>` for exact replay.
   - Added `tests/client_4p_state.cjs` (Layer 1): executes real `index.html` functions (`startOnlineMatch`, `createFighter`, `ensureRemoteInput`, `resetOnlineRound`, `swingFlags`, `sendOnlineHostSnapshot`, `applyGuestAckFromSnapshot`, `checkMatchEnd`, real `ws.onmessage` host input branch). Verifies 2P/3P/4P unique `p1..p4` ids, exactly one `isPlayer` matching `onlineSelfPid`, inward facing, spaced spawns; `remoteInputs[p2/p3/p4]` isolation with identical `seq`; `ackByPid[selfPid]` pruning + legacy fallback; per-pid snapshot acks; 3–4P Sudden Death tie-break.
   - Fixed real client bugs found while writing those tests:
     - `index.html::syncOnlineGuest` previously pruned `guestInputHistory` with legacy `guestTargetState.ack` (p2 only). Added `applyGuestAckFromSnapshot(snap)` so every guest prunes using `ackByPid[onlineSelfPid]`, falling back to legacy `ack` only when per-pid ack is absent.
     - `index.html::checkMatchEnd` Sudden Death previously required `roundStage === 2` and cursed only `sorted[0]`/`sorted[1]`. Now any Final/Online match (`roundStage >= 2`, covering 2P/3P/4P) with `>=2` top-stock tied leaders puts **all** tied top-stock leaders at 160% damage for 10s; clear stock leaders still win normally.
   - Hardened `worker/src/index.js`: replaced direct `for (... of this.ctx.getWebSockets())` loops with pre-filtered live-socket collections (`state` fanout, `match_end` reset, `handleDisconnect` survivors) so `!m.disconnected` is enforced at iteration time.
   - Expanded `tests/mutation_real_gate.cjs` to 13 real mutants: added `M11_GHOST_SOCKET_IN_ROOM_PLAYERS` (killed by `dst_room.cjs`), `M12_ACK_BY_PID_IGNORED` and `M13_4P_SUDDEN_DEATH_DISABLED` (killed by `client_4p_state.cjs`).
   - Hardened `scripts/auto_pr_review.cjs` P0 blockers: external http(s) URLs in `index.html` (only `www.w3.org/2000/svg` allowed), any `ctx.shadowBlur`, worker timers, `response.type === 'basic'`, `rematch_ready`, non-empty platforms, `eval`/`new Function`, new `.innerHTML =` (except static `STORY_CHAPTERS.map`), worker `msg.pid` trust, raw `for ... of getWebSockets()` loops, and unfiltered `.forEach/.map/.reduce` over sockets. Added an always-on rule self-test (must-block + must-allow fixtures) so the scanner cannot silently rot.
   - Upgraded `scripts/verify_all.cjs`: wired `client_4p_state.cjs` into `L1_UNIT_VM`, wired `dst_room.cjs` into `L2_REAL_FUZZ`, added `--repeat N` flakiness gate (`flaky` steps + per-repeat summary stored in `logs/verify_report.json`).
   - Added `.githooks/pre-push` + `scripts/install_hooks.cjs` (`git config core.hooksPath .githooks`); hook runs the full gate and aborts push on non-zero exit.
   - Added `AGENTS.md` (54 lines) with the 5-step Safe Change Protocol and hard rules.
   - Updated `.github/workflows/ci.yml` to also run `tests/client_4p_state.cjs` and `tests/dst_room.cjs`.

## Verification Evidence (Exact Command Outputs)

### Baseline before any edit
`node scripts/verify_all.cjs`:
```
TOTAL: 15 passed, 0 failed, 1 skipped in 4.73s
P0=0, P1=0 | 10/10 real mutants killed | 2200/2200 hostile fuzz trials
```

### After `226a414` — default run
`node scripts/verify_all.cjs` (exit `0`):
```
TOTAL: 17 passed, 0 failed, 1 skipped in 5.38s (repeat=1, flaky=0)
[PASS] L1_UNIT_VM        client_4p_state.cjs      (127ms) ...
[PASS] L2_REAL_FUZZ      dst_room.cjs             (155ms) PASS DST room: 1000/1000 seeded chaotic steps, 1000 invariant checkpoints passed (seed=9042026, 58ms)
[PASS] L3_REAL_MUTATION  mutation_real_gate.cjs   (2890ms) PASS real-code mutation gate: 13/13 real mutants killed (100% kill rate)
[PASS] L4_PERF_STATIC    perf_static_budget.cjs   (99ms) PASS perf/static budget: 8/8 guardrails verified
[PASS] L5_PR_DIFF_RISK   auto_pr_review.cjs       (349ms) PR review (origin/main): 45 files, +6663 lines | P0=0, P1=0
```

### Flakiness proof — 3 identical runs
`node scripts/verify_all.cjs --repeat 3` (exit `0`):
```
TOTAL: 17 passed, 0 failed, 1 skipped in 15.88s (repeat=3, flaky=0)
Each run: 13/13 mutants killed | 2200/2200 fuzz | 1000/1000 DST steps | P0=0, P1=0
```

### Seeds
- Default DST seed `9042026` passed 1,000/1,000 steps (plus 20 extra seeds `7919*k+13` manually probed with zero failures).
- Fuzzer seed `11002026` passed 2,200/2,200 hostile trials.

### Pre-push hook proof
- `bash -n .githooks/pre-push` -> exit `0`.
- Fake failing `node` (`exit 7`) prepended to `PATH`:
  `[pre-push] BLOCKED: verification failed (exit 7). Push aborted.` -> exit `1`.
- Real `node`: hook ran full gate, `TOTAL: 17 passed, 0 failed, 1 skipped in 5.51s`, hook exit `0`.
- `git config core.hooksPath` -> `.githooks` (installed in this clone).

## Task 2 — Browser E2E & Sustained FPS Status
- Playwright is **not installed** (`require.resolve('playwright')` fails), and local installation was **not authorized**, so no packages/browsers were downloaded.
- `L1_BROWSER_E2E` remains `SKIP` by design; the 4 existing Playwright suites (`gameplay.cjs`, `phase1.cjs`, `phase6.cjs`, `phase7.cjs`) run automatically once Playwright is present.
- Sustained 5s warm-up + 30s active-combat FPS numbers (`p50Ms`, `p95Ms`, `rawP95Ms`, `avgFrameMs`, `longestFrameMs`, `longFrameCount`, `dprCap`) are **not measured** in this CLI session; this remains the only open verification item alongside physical iOS/Android and live Cloudflare WAN checks.

## Open Manual Items
- Install Playwright locally (with authorization) and run the 4 browser suites + sustained FPS benchmark across 3 arenas × 2/3/4 fighters × 1280x720 / 390x844 / 360x780.
- Physical iOS Safari / Android Chrome touch and safe-area verification.
- Live Cloudflare Durable Object WAN latency/soak test.
