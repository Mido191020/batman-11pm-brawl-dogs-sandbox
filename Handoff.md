# Current handoff

**2026-12-29 · Bug fixes, nine suits and refactor · branch `feat/e2e-fix-refactor-suits`**

**Next action** Review the pull request, deploy the Worker from this branch (`cd worker && npx wrangler deploy`), then merge. Merging may publish the page straight away through GitHub Pages, so the Worker goes first.

- **Report:** [docs/report-2026-12-29](docs/report-2026-12-29/README.md) has every bug with its place, fix and test, the suit tables, before and after pictures, and the frame times.
- **Verification:** gate exit 0 (23 passed, 0 failed, 58/58 mutants, P0=0, P1=0). The six browser suites exit 0 with Playwright's Chromium in place of Chrome. 43 scenarios in a real browser pass, on `main` 26 did.
- **Suits:** drawn 1:1 with the hit box. Four fighters cost the same as before on a desktop and 3% more at phone size.
- **Refactor:** `update`, `draw`, `syncOnlineGuest`, `ws.onmessage` and the other large functions are now lists of named steps. No function has more than 60 branches.
- **Diagnostics:** `window.__BATMAN_ENGINE__` now exists only on localhost or with `?debug=1`.
- **Open, outside this repository:** the ONVO bridge file has to call the new helpers (section 5 of the report). Until then ONVO guests hear and see no hits.
- **Open, for the owner:** `dk1.mp3`, `dk2.mp3` and `gotham_intro.mp3` have no source or licence noted.
- **Not verified:** physical phones, WAN quality, and which Worker version is live.

# Earlier handoffs

**2026-12-26 · New interface, online 2–4P rooms, painted scenery and new suits · branch `feat/online-4p-suits`**

**Next action** Deploy the Worker (`cd worker && npx wrangler deploy`), then publish the page, then play one private room with four real phones. Deploy the Worker first: the new page also works with the older server, but late join and seat resume need the new one.

- **Rooms:** players may join during a match and wait for the next round. A dropped player or page reload gets the same fighter back. Silent phones free their seat. If the host leaves, the others return to the room and one becomes host. Details: [NETCODE](docs/NETCODE.md).
- **Guest play, 60 ms each way plus 25 ms jitter, local Chromium:** own direction flips `95 → 0`, own punch shows after `177 → 14 ms`, rival speed jump P95 `184 → 108`.
- **Offline fix:** an ordinary offline win threw `avenged is not defined` and froze before the end screen.
- **Rendering:** sky, city and vignette are painted once per screen size, arena and persona (`getScenePlate`). Median software-raster frame with four fighters: desktop `14.2 → 7.6 ms` (Clocktower), `14.4 → 5.8 ms` (Helipad); phone landscape `7.6–9.0 → 3.3 ms`. These are CPU raster numbers, not phone FPS.
- **Suits:** all nine redrawn. Art is 16% larger than before; hit boxes are unchanged.
- **Interface:** new lobby, sheets, room, pause, round card, result and match cards. Every button is at least 40 px and every text at least 12 px on every screen at six sizes (`tests/ui_screens.cjs`). The lobby shows the chosen rooftop live, so `assets/bg/lobby_noir.jpg` is no longer used. Chakra Petch (SIL OFL, Latin subset) is embedded. A first fight shows six short tips (`COACH_STEPS`), saved as `profile.coached`.
- **Interface bugs fixed:** Pause was missing in Story after a trip to the lobby; Story and online matches silently changed the match picked in the lobby; the key bar said Z is Surge but Z is Hit; the goal of each round was replaced by the countdown after one frame; the online room was cut off on phones held sideways.
- **Verification:** see `tests/online_rooms.cjs`, `tests/ui_shell.cjs` and eleven new mutants (`34/34` killed). The five browser suites also passed locally, in a scratch copy using Playwright's Chromium in place of Chrome.
- **Not verified:** physical phones, WAN quality, and which Worker version is live.

**2026-12-24 · PR #22 Issues #1–#6 Fixed (Uncommitted) · Sprint 11B open**

**Next action** Human review of uncommitted PR #22 Batch A+B fixes (`git diff --stat`), then decide commit/push and run single-variable `adaptResolution()` paired experiment for Sprint 11B.

## Starting point

- Branch `agy/09-verify-and-4p`, base HEAD `66acdab` (with uncommitted Batch A–C fixes in `index.html`, `worker/src/index.js`, `tests/relay.cjs`, and workflow docs). Do NOT touch `main`.
- Verification gate: **`19 passed, 0 failed, 1 skipped`** (`--repeat 3`, `flaky=0`, optional Playwright E2E skipped in `verify_all.cjs`), **`23/23` real mutants killed (100%)**, **`P0=0, P1=0`**.
- Bot playtest: `node tests/playtest_bots.cjs --mode=all --players=4 --duration=16` passes (`PLAYTEST_BOTS_PASS`, 0 errors).
- Chrome `159.0.8154.113`, Node `v24.22.3`, Power mode `Balanced`.

## Sprint 11A — Controlled 6×30s Benchmark + 10s Trace (COMPLETE)

- **Desktop (`1280×720`, 1× CPU, 3×30s):** median `56.1 FPS` (`55.1..57.7`), `p95 = 17.3 ms` (`17..32`), **`workP95 = 0.7 ms`** (`0.7..1.0`), `worst = 382.9 ms`, `dprEvents = 3–4` mid-match (`1.5 → 1 → 0.85`).
- **Mobile (`390×844`, 4× CPU, 3×30s):** median `43.0 FPS` (`30.6..45.6`), `p95 = 66.6 ms` (`66.4..116.6`), **`workP95 = 6.2 ms`** (`4.3..11.8`), `worst = 249.8 ms`, `dprEvents = 1–2` mid-match.
- **10s Mobile Chrome Trace:** `RunTask = 23,193.5 ms`, `FireAnimationFrame = 2,267.4 ms`, `FunctionCall = 2,103.5 ms`, `GPUTask = 1,634.8 ms`, `Layout = 159.8 ms`, `UpdateLayoutTree = 120.5 ms`.
- **Key finding:** JS simulation work is tiny (`<1 ms` desktop, `6.2 ms` mobile). The dominant spikes are compositor/GPU stalls + mid-match `adaptResolution()` `resizeCanvas()` reallocations.

## Sprint 11B — First Pass Result (OPEN — T11B Not Met)

Applied dirty-flagging for `tSurgeBtn`/`tDashBtn`/`tParryBtn`/`cdOverlay`, bounded tie loop in `checkMatchEnd()`, and `Math.sqrt` in `updateTrailChain()`.
- **Candidate `11b` (2×20s):** Desktop median `54.35 FPS` (`p95 = 33.2 ms`, `workP95 = 2.25 ms`, `dprEvents = 2–3`). Mobile median `35.75 FPS` (`p95 = 74.35 ms`, `workP95 = 10.4 ms`, `worst = 707.95 ms`, `dprEvents = 1`).
- **Verdict:** Did **not** beat baseline `p95` range. Do **not** claim Sprint 11B closed. `adaptResolution()` was left unchanged to preserve `tests/phase3.cjs` assertions.

## Shipped Changes (Verified by `verify_all.cjs`)

1. **Security hardening (`index.html`, `worker/src/index.js`, `sw.js`):**
   - Restricted `?ws=` query parameter to `*.workers.dev`, `localhost`, and `127.0.0.1`.
   - Clamped guest `fx` coordinates, sliced `label` to 24 chars, validated hex `color`, capped `ringBeams.length < 8`.
   - Guarded guest `match_end` on `gameState === 'playing'` and `msg.from === 'host'`.
   - Replaced raw `{ ...msg }` spread in Worker `event` broadcast with explicit allowlisted fields.
   - Scoped `sw.js` cache cleanup to `k.startsWith('batman-11pm-')`.
   - Coerced `localStorage` numeric fields for `leaderboard` and `rivalry`.
2. **Difficulty Levels (`S13`):** Added `Rookie` / `Knight` / `Legend +50%` lobby picker (`easy`/`normal`/`hard`) with strict allowlist fallback, scaling AI speed/parry/attack rates and coin rewards (locked to `normal` in online mode).
3. **Boss pacing:** Used uncapped `rawDamage` for knockback/launch scaling (display still caps at 280) and raised Boss `defMult` (`0.62 → 0.78`, titan `0.55 → 0.65`).
4. **Coin-sink Cosmetic Flair Shop:** Added safe `createElement`/`textContent` `FLAIR_SHOP` in locker (`profile.flair`, all 9 free suits stay untouched) and updated end-card goal hint.
5. **Leaderboard & end-card copy:** Fixed `finishMatch()` so bot wins never attribute player stats or push `0 KO / 0 Parry` rows; labeled `Online 3P/4P`, `Online 1v1`, `Semi-Final (4)`, and `Grand Final 1v1`; fixed `showStocks` for online 2–4P, `peer_left` non-promoted guest copy, and lobby `Online 2–4P` chip.
6. **Demo reference:** Saved X/Twitter demo inspiration link in [DEMO_REFERENCES.md](docs/DEMO_REFERENCES.md).
7. **PR #22 Batch A+B fixes (uncommitted on `66acdab`):**
   - **Issue 1 (Security):** Tightened `getOnlineWsBase()` to exact `batman-11pm-rooms.at744245.workers.dev` (`wss:`) or `localhost`/`127.0.0.1` only when page host matches; Worker `Number.isFinite` `fx` coords, `HOST_EVENT_KINDS`, `inMatch` guard on `join`/`match_end`, zero-timer `Date.now()` rate window (`400/s`), and profile `coins`/`crowns`/`flair`/`batStyle` validation + negative-case tests in `tests/relay.cjs`.
   - **Issue 2–3 (Online 3–4P UI, Flair & Leaderboard):** `ko_ring` double KO ring burst (`ringBeams.length < 8`), owned `fl.trim` re-equip in `FLAIR_SHOP`, filtered 0/0 bot-win leaderboard entries.
   - **Issue 4–6 (Physics, Caches, Polish):** `applyMovementDrag()` surge multiplier (`1.14`), guest `inputBuffer.cut` airborne guard, `Math.round(f.damage)` tie check, `suitLayers` keyed by `(suit, rimColor)`, single-entry `nameplateCache` eviction, `startMatch()` `longFrameCount`/`longestFrameMs` reset, FIFO `trails.shift()`, dedicated `hairHi` `beginPath()`, `'tactical'` ear silhouette, simplified ostinato frequency, explicit `storyPortrait(ch)` suit IDs.

## Open Risks & Next Steps

- Sprint 11B stays open pending a single-variable test of mid-match `adaptResolution()` / compositor stalls.
- **OpenCode review & 4P bot harness fix (2026-12-24):** Fixed `tests/playtest_bots.cjs` (portable Playwright resolution, `p1`–`p4` seat assignment in `createSimRelay()`, wait for guest `onlineRole` + `#btnOnlineStart` instead of pre-match `onlineMode`). Full `--mode=all --players=4 --duration=16` now passes (`offline p95Ms=2.8`, `desktop/mobile peakVy=-624`, `4P online desyncMedian=24.52px, desyncP95=68.71px, p95Ms=3.0, disconnectRecovered=true`, 0 errors).
- **Story Ch.1 pacing fix:** Raised Ch.1 from `1` to `2` stocks in `index.html` after the 100-game soak (`4aefd94`) showed `9.4s` median / `2.8s` min Ch.1 duration.
- **OpenCode governance:** Restart any OpenCode session started before `opencode.json` was added so `"edit": "deny"` and `"git push*": "deny"` take effect.
- Physical iOS/Android touch and live Cloudflare WAN tests remain manual-only.

## Windows release verification 2026-12-31

Based on b2943cbe. Removed the three undocumented recordings and switched the menu to the existing CC0-labelled battle file. Windows Chrome passed both baseline and revised gates, 29/29 each, 62/62 mutants. A two-client Wrangler loopback test passed both WebSocket upgrades and live snapshots. The isolated ONVO package in ../bird51-qa/dist passed a two-client simulated SDK mount test. The bridge and build script are in ../bird51-qa. Do not upload the old dist directory, which still includes the excluded files.

ONVO games_get confirmed Real Batman game-06f718d891dc v13. The repository only defines production batman-11pm-rooms. Cloudflare returned 10007 for batman-11pm-rooms-staging. Next verify a separate hosted staging relay and real ONVO room before promoting anything. No remote branch changes, deployment or publication.

## Controlled ONVO test and UI comparison · 2026-12-31

The Store stayed at v13. Verified the original link ID with v13, switched only the play link to v14, tested a private room with a signed-in Edge host and an InPrivate guest, then restored the same link to v13. Both joined and started. Host simulation advanced very slowly, and the guest showed "Connecting to room" while ONVO listed both seats. No reliable strike, rejoin or match-end proof. Both clients were closed. Do not merge or publish based on this test.

The first-parent sequence is 8fc13a1 → #49 a6f8947 → #50 f19f421 → suit restoration 90a5537. At 1366×768 Fight measured 227×56 before and after #49, then 340×84 after #50. On 390×844 it grew from 366×48 to 366×78. Hit grew from 68 to 80. The compact UI revision 92ea1f1 uses 292×62 desktop, 366×58 portrait and 68 for Hit. Windows gate 29/29. The interactive 60-frame report is in ../bird51-qa/visual/comparison.html.

The separate recovery change keeps the guest in its ONVO room after host silence. Two local Chrome clients passed simulated packet loss and retained both seats. The original host stall remains unresolved. Next reproduce with both clients visible on separate devices and verify the platform transport independently. No revised public test or Store submission.
