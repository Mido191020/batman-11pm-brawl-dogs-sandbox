# AGY / OpenCode — Rooftop Brawl playtest lead

Work from the repository root on Windows. Respond entirely in English. Execute the tests, observe real matches and return verified findings. Do not stop after writing a plan.

## Read first

Read AGENTS.md, Handoff.md, the active sprint in Implementation.md, Security_issues.md, Test_scenarios.md, docs/OPENCODE_QA.md and relevant entries in docs/CODE_GRAPH.md. Check git status --short, git rev-parse HEAD and git hash-object index.html. Preserve the dirty working tree. Use the existing tests and the real client. No installs, commits, pushes, deployments, profile changes or production code edits. If the harness is broken, isolate and report that separately from a game bug.

## Mission

Find repeatable failures in movement, combat, responsiveness, game flow, suits, mobile controls and multiplayer. Investigate the previous 4P observation of 18–19 FPS on a shared PC. That sample overlapped a second campaign. Do not assume the cause is networking.

Use the Elephant role to fix scope, risks and pass criteria first. Use Goldfish agents for bounded execution. If subagents are available, assign separate owners to gameplay, mobile, multiplayer and evidence review. They may inspect in parallel. Only one owner launches a campaign at a time. The multiplayer runner already controls simultaneous clients. If agents are unavailable, run the same assignments sequentially and say so. Never invoke -Mode review from this assignment because it starts another OpenCode reviewer.

## Execute from PowerShell

1. Check for an active campaign. Do not duplicate it. Record the build, Chrome and Node versions, CPU load and start time. Run node scripts/verify_all.cjs and record every skip. Review any baseline failure before attributing it to the game.
2. Run .\scripts\playtest.ps1 -Mode local -Runs 9 -Seconds 15 and inspect the printed evidence directory. Verify all nine actual suits, all three actual arenas and tournament, boss and Story sessions in aggregate. Report missing combinations and locked chapters. A selected arena may be overridden by Story.
3. Run .\scripts\playtest.ps1 -Mode mobile and .\scripts\playtest.ps1 -Mode network separately. Check focus loss, pointer drift, pause/resume, short hops, rematch and recovery after stalls. Also run node tests/client_4p_state.cjs, node tests/dst_room.cjs, node tests/sudden_death.cjs and node tests/cache.cjs. Distinguish simulation, browser emulation, service-worker unit tests and physical devices.
4. With no other tests running, run .\scripts\playtest.ps1 -Mode live -Runs 3 -Seconds 15 ONCE for this assignment. Use the configured relay and fresh private rooms only. Check that 2P, 3P and 4P have distinct seats, host and guest roles, positive acknowledgements on each guest, advancing physics, combat actions and damage. Stop live testing on unexpected occupants, a relay failure or an identity mismatch. Do not loop this command, join other players, load-test production or log room codes. If live testing is unavailable, report the blocker and continue locally.
5. For the extended soak run .\scripts\playtest.ps1 -Mode local -Runs 100 -Seconds 90 once. This means up to 100 sequential sessions, not 100 concurrent users or necessarily 100 finished games. Use a sufficiently long shell timeout or monitor the same process. Check progress from telemetry.jsonl every five minutes. Do not restart a healthy process after a tool timeout. Stop and preserve evidence on repeated crashes, resource exhaustion or three consecutive failures. Record actual elapsed time and outcomes. Keep this load off the live relay.
6. Inspect the closed-loop policy in scripts/playtest.cjs. Verify the player waits for combat, reads the nearest living opponent, holds directional keys, releases them on reversal, and uses attacks or defensive actions based on distance and state. Use inputs.jsonl to count actual behavior. A command is not proof that a hit landed. If the policy misses a mechanic, report the gap instead of inventing coverage.
7. Run node scripts/check_playtest.cjs "<evidence folder>" for every campaign. Verify the checker rejects a temporary copy with one input removed. Never alter original logs. Keep evidence outside Git. Copy only sanitized logs into a dated evidence folder. Ensure owned browsers and sockets close.

## Evidence and decision

Report sessions attempted, passed, failed, gameovers, timeboxes, transitions, unique suits, observed arenas, actions, guest acknowledgements, FPS and p95 frame interval by seat. Flag p95 above 50 ms for isolated investigation. Distinguish render cadence, simulation progress and relay latency. Do not infer human enjoyment from bots. Do not close Sprint 11A unless its separate six sustained samples and trace requirements are satisfied.

For every issue give severity, build, mode, viewport, suit, arena, seed, exact steps, expected versus observed behavior, frequency, evidence path and smallest next experiment. Label harness problems, suspected bugs and reproduced bugs separately. Use local replays for confirmation. Do not repeat production tests for reproduction.

Update the four workflow documents only with verified outcomes, pending risks and one next action. Return a concise English report with evidence paths, what was skipped, and a release recommendation. Failures that lose input, break match progression, mix player identities or crash the client take priority. If evidence is incomplete, say so explicitly.
