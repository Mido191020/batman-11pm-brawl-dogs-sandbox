# Phase 09 — 5-Layer Verification, Jump/DPR Fixes, Hardening & 2–4P Online Scaling

## Branch & Base
- Branch: `agy/09-verify-and-4p`
- Base: `origin/codex/08-art-suits-story` (`2aaeea5`)
- `main` (`306a9fc`): **untouched**

## Commits
1. `a3dc522` — `chore(verify): install 5-layer real-code verification engine baseline`
   - Extracted all 10 files from `agy_final_phase09_master_bundle.zip`.
   - Baseline `node scripts/verify_all.cjs`: **15 passed, 0 failed, 1 skipped (4.76s)** — `2200/2200` fuzz trials, `8/8` mutants killed, `8/8` perf/static guardrails, `P0=0, P1=0`.
2. `7c4a786` — `fix(feel,perf): prevent same-tick jump cut, mobile pointerleave drop, and mid-match DPR oscillation`
   - `index.html`:
     - Prevented same-tick `buffer.cut` from halving `f.vy` on Frame 0 (`const jumpedThisTick = buffer.jump > 0 && tryJump(f);`).
     - Softened mid-air jump-cut multiplier from `0.50` to `0.68` in both `releaseJumpCut()` and `update()`.
     - Removed `pointerleave` listener from `#tJump` so mobile thumb drift never kills jump height.
     - Deferred DPR step-up in `adaptResolution(dt)` until `gameState !== 'playing'` (never oscillates mid-match) and allowed `loop()` to invoke `adaptResolution(frameDt)` when `perfLowMode` is active outside combat so DPR still recovers cleanly between matches.
   - `tests/phase3.cjs`: updated recovery assertions to prove DPR holds steady during `'playing'` and restores outside active combat.
   - `node scripts/verify_all.cjs`: **15 passed, 0 failed, 1 skipped (4.51s)**.
3. `HEAD` (this commit) — `feat(online,sw): harden sw.js/worker and scale online rooms to 2-4 players`
   - `sw.js`: added 3500ms `AbortController` timeout (guarded for minimal VM contexts) and guarded cache writes with `response.status === 200 && !response.redirected && response.type !== 'opaque' && response.type !== 'error'` (never `response.type === 'basic'`). Kept invite query strings stripped from cache keys.
   - `worker/src/index.js`:
     - Self-contained `BrawlRoom` constants/helpers (`MAX_ROOM_PLAYERS = 4`, `SEAT_PIDS = ["p1".."p4"]`, `GUEST_EVENT_KINDS = new Set(["emote", "rematch_req"])`, `formatPlayer`).
     - Zero `setTimeout`/`setInterval` timers, 4 KB inbound payload cap, canonical `batStyle` (`ears`, `emblem`, `trim`), consistent `!m.disconnected` filtering.
     - Capacity scaled to 2–4 live seats with lowest-free-`pid` gap reuse and late-join rejection during active matches.
     - Solo host `start` rejected (`< 2` live players); `start` freezes and broadcasts ordered `players` roster.
     - Guest `input` stamps authoritative sender `pid` from attachment (ignoring guest-supplied `pid`).
     - Host `state` fans out to all live connected guests.
     - Guest `event` allowlisted to `emote` and `rematch_req`.
     - Mid-match guest disconnect keeps remaining survivors in `inMatch: true`; lobby host loss deterministically promotes lowest-`pid` survivor to `host`.
   - `index.html`: added `onlineSelfPid`, `remoteInputs`, `onlineRematchVotes`, per-pid `ackByPid`, 2–4 fighter spawn/HUD binding, per-pid input processing (keeping `phase2.cjs` and `phase4.cjs` compatible), and per-pid `peer_left` handling.
   - `tests/relay.cjs`, `tests/fuzz_real_code.cjs`, `tests/mutation_real_gate.cjs`: expanded for 3–4 player rooms, spoofed-`pid` protection, solo-start blocking, late-join blocking, allowlist enforcement, and 10 real mutants.
   - `node scripts/verify_all.cjs`: **15 passed, 0 failed, 1 skipped (4.87s)** — `2200/2200` hostile fuzz trials, **`10/10` real mutants killed (100%)**, `8/8` perf/static guardrails, `P0=0, P1=0`.

## Snapshot Payload Budget (Verified vs 4096B Worker Cap)
| Fighters | Worst-case serialized `state` snapshot | % of 4096B cap |
| --- | --- | --- |
| 2P | `530 bytes` | `12.9%` |
| 3P | `602 bytes` | `14.7%` |
| 4P | `675 bytes` | `16.5%` |

## Remaining Edge Cases & Human-Only Checks
- **Sustained Foreground Chrome FPS (2P/3P/4P)**: Not measured in this CLI session because neither Playwright nor Puppeteer is installed (`L1_BROWSER_E2E` skipped). Run separately in one visible Chrome window (5s warm-up + 30s active combat per arena, 2/3/4 seats) and record `p50Ms`, `p95Ms`, `rawP95Ms`, `avgFrameMs`, `longestFrameMs`, `longFrameCount`, and `dprCap`.
- **Stage-Two Sudden Death Tie-Break (3–4P)**: Current sudden death still prioritizes the first two sorted fighters at 160 damage (`index.html`). Decide rule for 3–4 tied leaders if desired in Phase 10.
- **Physical iOS Safari / Android Chrome & Live Cloudflare Edge WAN**: Manual verification still required for touch ergonomics, safe areas, and real-world latency.

## Phase 09 Cleanup Pass (High-ROI Items)
- **Unified CI on Node 24**: Removed duplicate `.github/workflows/ci.yml`; updated `.github/workflows/full-auto-verify.yml` to pin `node-version: '24'`, `timeout-minutes: 5`, `concurrency` with `cancel-in-progress: true`, and `permissions: { contents: read }`.
- **3–4P Sudden Death Tie-Break (`index.html` `checkMatchEnd`)**: Ranks alive fighters by highest `stocks` then lowest `damage`; triggers Sudden Death (`damage = 160`, `matchTime = 10`, narrowed arena) with **only** tied leaders (2-way, 3-way, or 4-way). Non-tied lower-ranked fighters are marked out (`alive = false; stocks = 0`) and already-eliminated fighters are never resurrected. Verified by [tests/sudden_death.cjs](file:///C:/dev/batman-11pm-brawl/tests/sudden_death.cjs) (wired into `scripts/verify_all.cjs`) and updated [tests/client_4p_state.cjs](file:///C:/dev/batman-11pm-brawl/tests/client_4p_state.cjs).
- **Background Timer Guard (`index.html` `updateRitualClock`)**: Short-circuits immediately when `document.hidden === true`.
- **Listener-Leak Audit**: Verified all 9 `window.addEventListener` / `document.addEventListener` registrations in `index.html` (`L2347`, `L3390`, `L3393`, `L3420`, `L3663`, `L3706`, `L8104`, `L8433`, `L8438`) sit at top-level boot scope — **0** inside repeatedly invoked functions. No duplicate-binding leak found.
- **Lightweight Living Index**: Added zero-dependency `scripts/gen_graph.cjs` -> `docs/CODE_GRAPH.md` (**62 lines**, non-blocking, not enforced by CI diff gate).
- **Final Gate (`node scripts/verify_all.cjs`)**: **18 passed, 0 failed, 1 skipped in 7.52s** — `2200/2200` fuzz trials, `1000/1000` DST room steps, **`13/13` real mutants killed (100%)**, `8/8` perf/static guardrails, `P0=0, P1=0`.
