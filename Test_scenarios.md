# Sprint acceptance scenarios

Use the sprint ID in [Handoff](Handoff.md). Check the corresponding [risk](Security_issues.md) before running a scenario. Record actual results separately from expectations.

## Repeatable combat checks

Use [the command guide](docs/OPENCODE_QA.md). Require an observed playing state after the countdown, a unique local seat, advancing ticks, finite positions, actual commands, damage and guest acknowledgements for online seats. Check the journal separately with `node scripts/check_playtest.cjs <directory>`. A missing or incomplete summary fails verification. Record observed suit, arena, mode, frame intervals and exit reason. Count gameover separately from the time limit.

- **Local** — Nine sessions cover all nine suits, three arenas and three modes in aggregate. This is not a full Cartesian matrix. Story starts with the first available chapter.
- **Touch and recovery** — Run the mobile and network suites. Browser touch emulation and a simulated relay do not validate physical phones or WAN quality.
- **Live** — Only when requested, use the three private room sizes. Record the actual device count and concurrent workloads. A p95 interval above 50 ms triggers a dedicated performance retest, not an automatic gameplay failure.
- **Negative control** — Copy verified logs to a temporary directory, remove one input sample from the copy and confirm the checker exits nonzero.

## T11A — Complete (Verified in Sprint 11A)

- Six sustained 30s samples (`1280×720` @ 1× CPU, `390×844` @ 4× CPU), environment record, and 10s mobile Chrome trace completed (`Handoff.md`).
- **PR #22 Batch A+B verification:** `node scripts/verify_all.cjs --repeat 3` (`19 passed, 0 failed, 1 skipped`, `flaky=0`, `23/23` mutants killed, `P0=0, P1=0`) + `node tests/playtest_bots.cjs --mode=all --players=4 --duration=16` (`PLAYTEST_BOTS_PASS`, 0 errors).

## Future checks

| ID | Action | Expected observation |
|---|---|---|
| T11B | Alternate baseline and candidate order across three paired runs per viewport. Run `node tests/phase3.cjs`. | Target p95 improvement exceeds the baseline run-to-run range, with no comparable regression on the other viewport. Physics and resize checks pass. |
| T12 | Run phase2, gameplay and phase7. Tap during hitstop, jump twice, attempt a third jump, blur and resume. | Buffered action fires once, third jump fails, no stale direction or dash. Record human feedback separately. |
| T13 | Replay a seeded bot encounter at each proposed difficulty and load an unknown difficulty. | Repeatable decisions under identical inputs, valid fallback and legal cooldowns. |
| T14 | Run phase4. Check anticipation, contact, parry and recovery against two targets. | Cues match the strike phase. No unintended duplicate damage. |
| T15 | Run phase6, client_4p_state, relay, dst_room and sudden_death. Disconnect a guest during a four-player round. | Remaining identities and acknowledgements stay distinct. A disconnect cannot revive an eliminated fighter. |
| T16 | Load a fresh, prior-version and malformed disposable save. Reload after earning a reward. | Nine free suits remain accessible. Valid progress persists and the same reward is not duplicated. |
| T17 | Run cache, phase0 and the full gate. Compare clean offline startup and repeated verification durations. | Offline play works, the graph is current and coverage is unchanged. Report CI time separately from local time. |

Suite names refer to `node tests/<name>.cjs`. Before and after edits run `node scripts/verify_all.cjs`. Report failures, skips, mutation results and risk scanner findings. A skipped browser group does not count as browser evidence.
