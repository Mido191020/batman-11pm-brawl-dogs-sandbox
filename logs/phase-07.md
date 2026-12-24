# Phase 07 — Mobile controls and readable names

## Decision and scope

A player holding movement and jump must be able to pause, lose pointer delivery and resume using fresh contacts immediately. Test that sequence instead of relying on an unclipped screenshot. Keep the arena, combat values, desktop input, network protocol and frame budget policy untouched.

## Evidence before the change

Verified in the local Chrome touch harness on the Phase 1 working snapshot, 375 × 667. Simultaneous movement and jump worked initially. The harness paused before either pointer sent a release event. Fresh pointer IDs failed to reacquire movement and jump. The D-pad also left a held direction after capture loss. A 12-unit canvas name rendered at 7.27 CSS px, measured from the text transform and backing-store ratio. An unobstructed button alone could not catch any of these three failures.

## Five whys

1. Why can a player stop responding after an interruption? The next input can be rejected by the control's single-owner check.
2. Why is there an existing owner? The old finger never delivered its final pointer event.
3. Why does pausing leave it alive? The global reset cleared keys, the visual knob, pressed classes and action buffers while each gesture kept its private ID.
4. Why did release handling miss this case? The directional handlers only retired IDs on pointerup and pointercancel, without explicit capture-loss or reset handling.
5. Why was it easy to miss? The previous layout checks inspected geometry. A reproducible interrupt, resume and new-contact sequence was missing.

## Changes and boundaries

- Register the D-pad, analog and jump ownership resets once during setup. Invoke them during the existing input reset. Reuse the analog reset for the knob, arc, edge tracking, direction and border. Remove redundant element caches.
- Handle lostpointercapture alongside normal cancellation. A stale or unrelated pointer cannot clear another finger's movement. The global jump reset retires ownership without firing an extra jump cut.
- Pass the actual world scale to the fighter labels. When touch is available and a 12-unit name would be below 11 CSS px, round the required world-space size up, capped at 20. Add a dark outline and constrain the text to 122 world units. Raise the local arrow by the same size difference. The normal 12-unit path remains in place on larger displays.
- The 20-unit cap means a world scale below 0.55 can still yield smaller text. Extremely long names can be compressed horizontally. This change does not solve every possible overlap during melee.

## Repeatable guardrails

Run from the repository root with Node, installed Chrome and Playwright resolvable by Node. No runtime packages were added to the client.

```sh
node tests/phase7.cjs
```

The harness intercepts the document, blocks external requests and disables service workers. Only the in-memory test response exposes the direction and input buffers. Playwright touch taps exercise match start, pause, resume and pad switching. Synthetic pointer events isolate two-finger ownership, unrelated cancellation, interruption without release, capture loss, D-pad reversal and action buffering within one task before the simulation consumes input. This verifies input delivery into the buffer, not physical button-to-display latency.

| Chrome touch viewport | Measured name size | Visible clipped controls | Horizontal overflow | Input checks |
| --- | ---: | ---: | ---: | --- |
| 375 × 667 | 11.51 CSS px | 0 | 0 | pass |
| 390 × 844 | 11.33 CSS px | 0 | 0 | pass |
| 844 × 390 | 11.14 CSS px | 0 | 0 | pass |

Reject on any browser exception, failed direction or action assertion, visible clipping beyond half a CSS pixel, gameplay touch button below 44 CSS px, horizontal document overflow or measured name size below 10.9 CSS px (0.1 rounding tolerance). Results above cover the isolated phase implementation. Repeat against the integrated branch.

## Remaining verification and rollback

Physical Android and iOS phones, browser chrome, safe-area changes and real operating-system interruptions remain unverified. A real device should repeat the hold, interrupt and resume sequence with both control modes and rotation. The assumption that the larger labels improve recognition under combat load is a usability hypothesis. Revert this phase's isolated commit to restore the previous controls and labels, with no data migration.

## Integrated branch verification & single-window FPS benchmark

- Integrated `codex/06-online` (`e4ebb13`) into `codex/07-mobile` (`buffer.cut` decay & `guestInputHistory`, Worker ghost socket filter, dynamic `sw.js` cache cleanup, `tests/review_fixes.cjs`).
- Deduplicated touch reset hooks into a single `touchResetHooks` registry covering D-pad, analog stick, and jump button (`lostpointercapture` bound on all three).
- Added bounded offscreen `nameplateCache` (`2x` crisp sprite canvas, max 64 entries) replacing per-frame `ctx.font` / `strokeText` / `fillText` in combat.
- Added fast Node regression checks (`tests/copy.cjs`, `tests/effects.cjs`, `tests/watchdog.cjs`) to `.github/workflows/ci.yml`.
- Updated `tests/phase7.cjs` to measure rendered CSS px from offscreen nameplate `drawImage` blits (`11.51`, `11.33`, `11.14` CSS px across `375×667`, `390×844`, `844×390`).

Single uncontended foreground Chrome window (`1280×720`, 5s active combat input, `shadowBlurCount: 0`):

| Run | FPS | p50Ms | p95Ms | rawP95Ms | avgFrameMs | longestFrameMs | dprCap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Before `nameplateCache` | 60.1 | 0.6 | 1.2 | 16.8 | 0.75 | 999.2 | 1.5 |
| After `nameplateCache` | 60.1 | 0.7 | 1.1 | 16.8 | 0.74 | 716.0 | 1.5 |

The earlier ~40 FPS measurements reflected dual-Chrome test-harness contention rather than JS/canvas frame time; in a single foreground Chrome window the game holds 60.1 FPS with ~0.7ms median JS work.
