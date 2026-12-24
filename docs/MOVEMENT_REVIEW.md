# Movement and verification review

## Phase 0–10 follow-up on 4aefd94

Use the [code graph](CODE_GRAPH.md) for source locations. Earlier measurements below describe a different working tree.

| Phase | Current behavior or verification |
|---|---|
| 0 | The mutation runner treats unexpected process failures as errors. A missing input must fail its self-test. |
| 1 | The browser suite checks all nine suit selections, the site emblem and three touch viewports. |
| 2 | Offline buffered inputs now pause through hitstop. A 155 ms freeze previously exhausted the 120 ms window. |
| 3 | Card comparisons use cached fields. Portrait rendering skips distant opponents with a margin for interpolation and speech. Low mode omits the full-screen vignette. |
| 4 | Boss windup temporarily replaces the crown. Speech moves above the warning. |
| 5 | Keep the earlier male head and torso art. Exercise vector fallback, hit flashes and cached layers. |
| 6 | Guest quick taps delay the cut until the second tick. Failed sends retain actions within the existing buffer and do not advance the packet sequence. |
| 7 | Resetting input cancels the previous double-tap direction. Holding Escape cannot repeatedly toggle pause. |
| 8 | Reassigning local control refreshes the charge meter even with the same fighter name, ID and suit. Tournament stock visibility updates on mode changes. |
| 9 | Additional mutations cover input, prediction, HUD, warnings and rendering. |
| 10 | Recheck seeded room transitions, guest acknowledgements, sudden death and browser recovery. No live deployment is involved. |

### Performance evidence

Run `node tests/phase1.cjs --bench` with Playwright accessible and Chrome installed. Each sample covers five seconds. The phone case uses a 390 × 844 viewport and 4× CPU throttling. The desktop case uses 1280 × 720.

| Standalone sample | Desktop FPS | Phone FPS | Phone p95 frame interval |
|---|---:|---:|---:|
| Before this pass | 58.7 | 21.3 | 166.5 ms |
| After this pass | 25.3 | 14.8 | 200 ms |

Both frame rates fell in the standalone comparison. These unpaired samples do not establish the cause. The reduced work is covered by behavior tests, but a performance gain is unproven. Before release, alternate baseline and candidate on the same idle device, record at least three 30-second matches per build, and inspect the longest frames with browser profiling. Verify that low mode preserves readable labels, attack warnings and offscreen arrows.

## Prior review

Reviewed local branch agy/09-verify-and-4p at 2f3184b plus working changes. The branch already contains Phase 9 and Phase 10. Use [the generated map](CODE_GRAPH.md) for current entry points.

## Reproduced and changed

- A buffered press and release launched at 650 and then retained only 442 units/s before gravity in the isolated control test. Short hops now retain 552.5. A full jump stays at 650. Air acceleration rises from 16 to 21 per second. These are tuning choices, not a historical physics rollback.
- Guest movement was missing the host's horizontal damping and used a different surge cap. Both paths now use applyMovementDrag. The parity test samples grounded and airborne movement with reverse, stationary and forward starting speeds. It does not simulate packet loss.
- Male torso and head painting comes from 2c30476. Current portraits, arm guards and larger layer buffers stay in place.
- Mutation testing previously copied the entire worker tree and treated timeouts as kills. It now copies worker/src, runs up to three isolated batches and fails on signals. Exit code 1 from an unrelated test error could still look like a kill. Run the clean suites first.
- A missing registered test now fails verification. Local verification refreshes the graph. CI compares generated content. The diagram and test routing are curated, so review edges when changing calls.

## Measurements and follow-up

Local Node 24 baseline took 7.16 s. Three CI-mode runs took 5.05, 5.19 and 5.02 s. All killed 16/16 mutants. This excludes checkout, runner queues, uploads and browser time. The workflow does not provision Playwright. Four Chrome suites passed separately.

Chrome phase1 sampled five seconds of gameplay per viewport. At 390 x 844 with 4x CPU throttling it measured 11.4 FPS and 249.8 ms p95 frame interval. At 1280 x 720 without throttling it measured 35.2 FPS and 66.6 ms p95. Treat these as single-run observations on this machine. No controlled historical FPS comparison was made.

1. Profile a fixed match on a physical phone. Compare wall-clock frame intervals against JS work and compositor time. The engine caps elapsed simulation time at 100 ms per callback. Longer stalls can feel like slow motion. Raising that cap adds catch-up work and needs a separate test.
2. Test jump taps at the start of hitstop and during loss of focus. Guest prediction still applies a buffered short hop immediately, while authority defers the cut one tick. Check reconciliation before changing wire semantics.
3. Keep the offline file launchable. Extract shared movement calculations first, then isolate input and prediction with parity tests. Splitting runtime files requires testing file URLs, cold offline loads and service-worker updates together.
