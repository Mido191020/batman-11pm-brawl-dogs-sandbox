# Sprint roadmap

Start with [Handoff](Handoff.md) for the current task. Match its sprint ID to the [risk register](Security_issues.md) and [acceptance scenarios](Test_scenarios.md). Use the [architecture graph](docs/CODE_GRAPH.md) to find the smallest relevant code section.

## How we work

1. **Planner (Elephant)** identifies the player problem, checks the evidence, considers alternatives and specifies one small deliverable. Before implementation, record its scope here, its risks and its tests in the companion files.
2. **Implementer (Goldfish)** works on that deliverable only. Reproduce the problem, make the smallest reversible change and run the named tests plus the repository gate. Record new discoveries separately from the current task.
3. **Reviewer** compares the diff and evidence with the agreed criteria. Flag architectural trade-offs, subjective feel and device-only checks for human review. A passing test cannot settle those questions.
4. **Handoff** records the result, remaining risks and one next action. Keep the same sprint open if evidence is missing. When closing it, update this roadmap and the matching risk and test rows together.

These are roles. One agent can perform them in separate passes. No specific model, orchestration service or new dependency is required.

## Evidence workflow for every substantial sprint

Adapted from the supplied `top].txt` methodology. Use the following questions in the sprint brief.

1. **Depth** — What could a superficial test miss? Inspect the rawest relevant evidence available. A connected socket alone cannot establish that a guest can move and fight.
2. **Altitude** — What player outcome matters? Select a measurable decision and the result that would change it. For combat, a stationary bot with zero attacks is an invalid test even if the page loaded.
3. **Range** — Which alternative explanation or boundary case could overturn the result? Select one relevant comparison, such as the same 4P workload with no other browser campaigns running.
4. **Verification** — Name the runnable instrument, an independent check and a stop rule. Preserve the seed, build, scenario and observations. If the instrument fails, report missing evidence. Do not infer player enjoyment from automated input counts.

Use [OpenCode QA](docs/OPENCODE_QA.md) as a repeatable validation task within the active sprint. It does not replace the controlled performance study. Add a reproduction to the appropriate test suite before fixing a confirmed bug.

## Current gap

Phases 0–10 have behavioral coverage. The latest standalone measurements fell from 58.7 to 25.3 FPS on desktop and from 21.3 to 14.8 FPS on throttled mobile. The runs were unpaired. Rendering, simulation catch-up and browser scheduling remain plausible causes. A new effects pass or an engine split would make attribution harder.

## Sprint 11A — Complete (6×30s Benchmark + Trace Done)

- Sprint 11A benchmark and trace are complete (see `Handoff.md` and `docs/PERFORMANCE.md`). Sprint 11B remains open pending a single-variable `adaptResolution()` / compositor stall experiment.
- PR #22 Issues #1–#6 (security, 3–4P UI, flair/leaderboard, physics/netcode, render caches, visual/audio polish) are implemented and verified on `agy/09-verify-and-4p` (uncommitted on `66acdab` awaiting human review).

## Sprint 18 — Bug fixes, nine suits and refactor (2026-12-29, in review)

- **Done:** the repository side of the fix blueprint, the bugs found in 43 browser scenarios, nine redrawn suits, and the large functions split into named steps. Evidence is in [the report](docs/report-2026-12-29/README.md).
- **Closes** risks S11B, S12, S14 and S18 in the [risk register](Security_issues.md).
- **Sprint 11B stays open:** a slow phone now resizes at most once per match, but the paired frame-rate study of T11B has not been repeated.
- **Left for the owner:** Worker deployment, the ONVO bridge file, real phones and a WAN match.

## Proposed queue

| Sprint | Gap and candidate deliverable | Exit evidence |
|---|---|---|
| 11B | Address one measured bottleneck, keeping 60 Hz physics intact | S11B / T11B |
| 12 | Recheck short taps, double jumps and steering across keyboard and touch | S12 / T12 |
| 13 | Make bot decisions legible and difficulty consistent | S13 / T13 |
| 14 | Improve strike timing and counter feedback | S14 / T14 |
| 15 | Check 2–4 player recovery under delay and disconnection | S15 / T15 |
| 16 | Evaluate progression without locking existing free suits | S16 / T16 |
| 17 | Assess one offline-safe module boundary and CI cost | S17 / T17 |

Sprint 18 was requested directly and ran outside this queue. Revisit later proposals when the current result is known. Split a proposal before starting it if it needs multiple independent changes.
