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

## Online 2–4P rooms

- **Automated:** `node tests/online_rooms.cjs` covers late join, next round, seat resume, stranger, page reload, watcher, dead phone, glide under jitter, offline win and painted scenery.
- **Four phones (open):** join one room, start, let one phone lock its screen for 10 s, let another reload the page, then let the host leave. Expect every player back in the room and able to start again.

## Interface

- **Automated:** `node tests/ui_shell.cjs` covers Pause after a trip to the lobby, the match picked in the lobby, key labels against real keys, and the round goal. `node tests/ui_screens.cjs` (Playwright) opens every screen at 1280×720, 844×390, 667×375, 390×844, 375×667 and 360×640 and checks button size, text size, nothing cut off, and Start visible in a room of four.
- **By hand on a real phone:** reach every fight button with one thumb, type a name with the keyboard open, and send an invite from the share menu.

## Fixes, suits and refactor of 2026-12-29

- **Automated:** `node tests/master_fixes.cjs` runs the real page and Worker without a browser. It covers match end, saves, safety, controls, rooms, tips, ONVO, picture quality, sound, shop and suits. Add the start of a test's name as third argument to run that group only.
- **Automated, browser:** `node tests/suit_silhouettes.cjs` compares the black outlines of all nine suits idle, running and striking. Two suits may share at most 85%.
- **By hand (open):** in an ONVO room with two devices, pick different suits, fight, ask for a rematch and let the host leave. Expect sounds, sparks and the right suits on both screens once the bridge calls the new helpers.
- **By hand (open):** one 4-player match on a real iPhone and a real Android phone. Expect no freeze during the match and music from the first tap.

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
