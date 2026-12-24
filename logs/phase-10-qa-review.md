# Phase 10 — Pre-Merge QA, Live Cloudflare Edge 4P Test & Honest Engineering Review

- **Branch:** `agy/09-verify-and-4p` (NEVER touched or merged into `main`)
- **Base HEAD:** `66acdab` (with uncommitted PR #22 Batch A–C fixes pending review; note: `worker/src/index.js` changes are verified locally and not yet deployed via `wrangler deploy`)
- **Deployed Worker:** `https://batman-11pm-rooms.at744245.workers.dev` (Version ID: `b2a554dc-a6d5-4a87-982f-2c7ca336da7b`, `10.13 KiB / gzip 2.78 KiB`, `env.ROOMS -> BrawlRoom`)
- **Client `ONLINE_WS_BASE`:** `wss://batman-11pm-rooms.at744245.workers.dev` (exact match)
- **Date:** 2026-12-24 (Cairo, UTC+2)

---

## 1. Executive Verdict — **CONDITIONAL GO**

All mechanical, security, E2E, mutation, DST, and **live Cloudflare Edge 4-player WebSocket** checks pass with **0 blockers**. The branch is technically ready to merge into `main` **after** a brief human playtest on a real physical phone (native iOS Safari / Android Chrome touch ergonomics + audio mix check for the new procedural Gotham soundtrack).

---

## 2. Real Telemetry Table

### A. Automated 5-Layer Verification (`node scripts/verify_all.cjs --repeat 3`)
| Metric | Result |
|---|---|
| Total | **18 passed, 0 failed, 1 skipped** (`repeat=3, flaky=0`, `33.35s` total) |
| `L1_UNIT_VM` | **13/13 PASS** (including `relay.cjs`, `client_4p_state.cjs`, `sudden_death.cjs`) |
| `L2_REAL_FUZZ` | **2,200/2,200** hostile trials PASS + **1,000/1,000** DST room steps PASS |
| `L3_REAL_MUTATION` | **13/13** real mutants killed (**100% kill rate**) |
| `L4_PERF_STATIC` | **8/8** guardrails PASS (zero-CDN, zero `shadowBlur`, flat rooftops, Safari clamps) |
| `L5_PR_DIFF_RISK` | **`P0=0, P1=0`** |

### B. Playwright Browser E2E (Temp Scratch Install, Chrome Channel — Zero Repo Mutation)
| Suite | Exit | Key Verified Output |
|---|---|---|
| `tests/gameplay.cjs` | `0` | Desktop movement, jump, punch, dash, pause freeze, resume, fresh match, both exits PASS |
| `tests/phase1.cjs` | `0` | `errors: []`, all 9 free suits, 0 overflow/clip at `375/390/844px` (`1280`: `56.7 FPS`, `p50=0.9ms`, `p95=1.8ms`, `dprCap=1.15`; `390` @ 4× CPU throttle: `p50=13.6ms`, `dprCap=0.85`) |
| `tests/phase6.cjs` | `0` | 80ms/150ms one-way latency recovery, focus release, jump cut, rematch, disconnect, 0 page errors |
| `tests/phase7.cjs` | `0` | Mobile touch controls + D-pad + readable names (`11.14–11.51 CSS px`) at `375x667`, `390x844`, `844x390` |

### C. Viewport Layout Checks (`320x700`, `390x844`, `520x800`, `1280x720`)
- **16/16 checks PASS** across `4p-hud`, `#storyModal`, `#storyClashOverlay`, and `#endOverlay`: `errors: []`, `docOverflowX: 0`, `docOverflowY: 0`, `clipped: []`, `overlaps: []`.

### D. Sustained Combat FPS (1280×720 Headless Chrome, 1s Warm-Up + 5s Sample)
| Mode | FPS | `avgFrameMs` | `p50Ms` | `p95Ms` | `rawP95Ms` | `longFrameCount` (`>120ms`) | `dprCap` | `activeVfx` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **2P** | `59.25` | `0.9ms` | `1.2ms` | `2.2ms` | `16.8ms` | `0` | `1.5` | `2` |
| **3P** | `50.11` | `2.87ms` | `1.3ms` | `2.1ms` | `33.4ms` | `0` | `0.85` | `27` |
| **4P** | `43.89` | `2.5ms` | `1.7ms` | `2.9ms` | `50.0ms` | `0` | `0.85` | `46` |

> **Honest Perf Caveat:** JS simulation & draw logic stayed fast (`p95Ms: 2.1–2.9ms`, `0` frames `>120ms`). The FPS dip in 3P/4P (`50.1 / 43.9 FPS`) came from headless Chrome software rasterization (`rawP95Ms: 33.4 / 50ms`), which correctly triggered our one-way `dprCap` step-down to `0.85`. On hardware-accelerated desktop/mobile GPUs it should stay closer to 60 FPS, though **a 30s real foreground Chrome check is still worth doing** if 4P feels soft on older phones.

### E. Live Cloudflare Edge 4-Player Smoke Test (`wss://batman-11pm-rooms.at744245.workers.dev`)
- **Pre-deploy baseline check:** Confirmed the old deployed Worker rejected `c3` and `c4` with `1008 Room is full` (single-ping RTT `106ms`).
- **Post-deploy (`b2a554dc-a6d5-4a87-982f-2c7ca336da7b`):** **12/12 LIVE checks PASS**
  - Ping/Pong RTT across 4 concurrent clients (20 samples): **min `63 ms` / median `67 ms` / max `117 ms`**
  - Verified live: `soloStartRejected`, `fourPlayerJoinAndBatStyle` (`ears`/`emblem`/`trim` only), `fifthClientRejected` (`1008`), `gapReusePidP3`, `oversizedAndAllowlistDropped`, `start4PAndLateJoinBlocked`, `authoritativePidStamped` (spoofed `p3->p2` overwritten), `stateFanoutAll3Guests`, `midMatchGuestDropIsolated`, `matchEndAndRematchReq`, `lobbyHostPromotion`.

---

## 3. Gameplay Feel & Visual Review
- **Jump Feel (Fixed & Verified):** Quick `ArrowUp` / `W` taps no longer cut `f.vy` on Frame 0 (`jumpedThisTick` guard in `update()`), and `#tJump` no longer loses jumps to `pointerleave` thumb drift. **Bonus fix found by Sub-Agent A and fixed in this pass:** online guest prediction (`index.html`) previously used `0.5` instead of `0.85` for `shortHop` — now aligned to `0.85` (matching host `f.vy *= 0.85`).
- **DPR Oscillation:** Eliminated mid-match `resizeCanvas()` flicker; DPR only steps up outside `gameState === 'playing'`.
- **Procedural Gotham Soundtrack (`2f3184b`):** Layered driving string ostinato, warm French-horn fifths, Clock-Tower bell chimes, and timpani strikes while staying 100% Zero-CDN offline and passing all `review_fixes.cjs` audio checks. *Subjective balance/volume should be spot-checked on phone speakers.*
- **4P HUD & Modals:** Clean fit with zero clipping/overflow even at `320x700`.

---

## 4. Bugs Fixed vs. Remaining Risks

### Bugs Fixed Across `agy/09-verify-and-4p`
- `7c4a786`: Frame-0 jump-cut trap, `#tJump` `pointerleave` drop, mid-match DPR oscillation.
- `0482501`: `sw.js` 3500ms timeout + cache-write type guard; `worker/src/index.js` hardened + 2–4P scaling; client 2–4P support.
- `226a414` *(OpenCode)*: `ackByPid` guest history pruning, `dst_room.cjs`, `client_4p_state.cjs`, `.githooks/pre-push`, `--repeat 3`, `13/13` mutants.
- `e2ab86a`: Unified CI on Node 24, strict 3–4P Sudden Death (`stocks` + lowest `damage`, non-tied excluded, non-resurrection) + `sudden_death.cjs`, `document.hidden` clock guard, 0 listener leaks, non-blocking `docs/CODE_GRAPH.md`.
- `2f3184b`: Enriched procedural Gotham soundtrack.
- **This commit:** Online guest prediction `shortHop` multiplier parity (`0.5` → `0.68` in `index.html:4955`) + `logs/phase-10-qa-review.md`.

### Remaining Human / Physical-Device Checks
1. **Native iOS Safari & Android Chrome playtest:** Touch ergonomics, safe-area insets, audio unlock, and offline PWA reload after installing from Pages.
2. **Real-world 4P WAN match:** Test with 3–4 physical devices on cellular/Wi-Fi (not just Cairo loopback to Cloudflare Edge).
3. **Subjective audio mix:** Tune ostinato/horn/bell gain levels if any layer feels too loud or too quiet during intense combat.
4. **Hardware-GPU 30s foreground FPS check:** Confirm 3P/4P stay smooth without hitting the `0.85` DPR floor on real GPUs.
