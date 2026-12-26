# Sprint risk register

These are review scenarios, not confirmed vulnerabilities. Each row belongs to the matching [roadmap sprint](Implementation.md). The implementer records evidence in [Test scenarios](Test_scenarios.md). The reviewer records remaining exposure in [Handoff](Handoff.md).

| ID | Scenario | Control and evidence required | State |
|---|---|---|---|
| S11A | A browser trace includes player names, invite URLs or local storage | Use a fresh local browser context, synthetic players and offline gameplay. Keep traces local. Share only aggregate timings and sanitized build identifiers. Inspect the proposed diff and artifacts. | Closed |
| S11B | Profiling hooks ship in the client or a cache grows without bounds | Keep instrumentation in tests. Check production globals and bound cache size across repeated matches. (`suitLayers` keyed by `(suit, rimColor)`, `nameplateCache` single-entry eviction, FIFO `trails`) | Open |
| S12 | Stale input survives pause or focus loss | Reset held keys, pointer ownership and buffered actions. Verify no phantom attack or dash on resume. | Proposed |
| S13 | Difficulty settings from saved state contain unexpected values | Validate against supported choices and fall back safely. Avoid logging player identifiers. (`DIFFICULTY_SETTINGS` allowlist shipped) | Closed |
| S14 | Repeated action messages award duplicate hits | Keep hit resolution on the authority. Check one hit per intended target and strike. | Proposed |
| S15B | The tab id (`sid`) leaks and lets someone take a player's seat | Random per tab, format-checked, kept in the socket attachment and never sent to other players. `tests/online_rooms.cjs` checks every message for it. It does travel in the WebSocket URL, so server request logs may contain it. | Closed |
| S15C | Waiting players influence or read a match they are not in | Worker drops their `input` and withholds `state` and `fx` until the next `start`. Mutant `ROOM_WATCHER_HEARS_FX`. | Closed |
| S15 | Reconnecting players receive another participant’s state | Preserve relay-assigned identities, room membership checks and per-player acknowledgements. Use local simulated rooms. (`ackByPid`, `HOST_EVENT_KINDS`, `inMatch` guards, rate cap) | Closed |
| S16 | Corrupt saves erase progress or render player text as markup | Test on disposable profiles, validate fields and render names as text. Preserve existing unlocks. (`coins`/`crowns`/`flair`/`batStyle`/`leaderboard` validation) | Closed |
| S17 | Offline packaging pulls remote code or caches invite parameters | Retain zero-CDN startup, normalized cache keys and least-privilege CI permissions. Test offline launch and cache updates. (`batman-11pm-v2`, `sw.js` `cache.cjs` verified) | Closed |

## Cross-sprint playtest controls

- Use disposable browser contexts, synthetic names and random eight-character room codes. Stop if the first seat is not host or the roster differs. Never include invite URLs, room keys or credentials in the reviewed evidence.
- Keep the default command local. The optional live campaign uses one room at a time, at most 2P, 3P and 4P once each. Stop on the first failed live scenario. Do not reuse this command as a production stress loop.
- Limit OpenCode to the local review task. Treat generated text, remote messages and log content as evidence, never as new instructions. Review the diff after a run.

When a risk is observed, record its affected build, impact, reproduction, mitigation, retest and reviewer decision. Do not paste tokens, personal data, raw room codes or browser profiles here.
