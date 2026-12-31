# Sprint risk register

These are review scenarios, not confirmed vulnerabilities. Each row belongs to the matching [roadmap sprint](Implementation.md). The implementer records evidence in [Test scenarios](Test_scenarios.md). The reviewer records remaining exposure in [Handoff](Handoff.md).

| ID | Scenario | Control and evidence required | State |
|---|---|---|---|
| S11A | A browser trace includes player names, invite URLs or local storage | Use a fresh local browser context, synthetic players and offline gameplay. Keep traces local. Share only aggregate timings and sanitized build identifiers. Inspect the proposed diff and artifacts. | Closed |
| S11B | Profiling hooks ship in the client or a cache grows without bounds | `window.__BATMAN_ENGINE__` exists only on localhost or with `?debug=1`. Trim colours must be `#rrggbb` in the page and in the Worker. At most 12 pictures per suit and 12 floor pictures per kind. Tests `security: at most`, `security: only`, `security: the diag`, mutants `SUIT_CACHE_GROWS`, `FLOOR_PICTURES_GROW`, `DIAGNOSTICS_PUBLIC`, `TRIM_UNCHECKED`. | Closed |
| S12 | Stale input survives pause or focus loss | `resetInputs()` drops keys, touches and buffered actions on pause, blur, `pointercancel` and a return to the tab. A returning guest also drops old host pictures. Tests `controls: a finger`, `online: a guest who`, mutant `OLD_PICTURES_AFTER_TAB`. | Closed |
| S13 | Difficulty settings from saved state contain unexpected values | Validate against supported choices and fall back safely. Avoid logging player identifiers. (`DIFFICULTY_SETTINGS` allowlist shipped) | Closed |
| S14 | Repeated action messages award duplicate hits | Hits are decided on the host. Each swing and each batarang keeps the list of who it hit, so a repeat does nothing. A result that arrives twice pays once. Tests `security: one swing`, `match end: a finished`, mutant `PAY_TWICE`. | Closed |
| S15B | The tab id (`sid`) leaks and lets someone take a player's seat | Random per tab, format-checked, kept in the socket attachment and never sent to other players. `tests/online_rooms.cjs` checks every message for it. It does travel in the WebSocket URL, so server request logs may contain it. | Closed |
| S15C | Waiting players influence or read a match they are not in | Worker drops their `input` and withholds `state` and `fx` until the next `start`. Mutant `ROOM_WATCHER_HEARS_FX`. | Closed |
| S15 | Reconnecting players receive another participant’s state | Preserve relay-assigned identities, room membership checks and per-player acknowledgements. Use local simulated rooms. (`ackByPid`, `HOST_EVENT_KINDS`, `inMatch` guards, rate cap) | Closed |
| S16 | Corrupt saves erase progress or render player text as markup | `cleanProfile()` checks every field of a save and keeps the good ones. Names are rendered as text. Tests `saved data: a damaged save`, `saved data: a good save`. | Closed |
| S17 | Offline packaging pulls remote code or caches invite parameters | Retain zero-CDN startup, normalized cache keys and least-privilege CI permissions. Test offline launch and cache updates. (`batman-11pm-v2`, `sw.js` `cache.cjs` verified) | Closed |
| S18 | A dead phone keeps its seat because a sleeping room forgets the time of its last message | `lastSeenAt` is stored with the socket, at most every 10 s. Tests `room server: a dead`, `room server: the time`, mutants `GHOST_FORGOTTEN`, `SEEN_EVERY_MESSAGE`. | Closed in code, Worker not deployed |

## Cross-sprint playtest controls

- Use disposable browser contexts, synthetic names and random eight-character room codes. Stop if the first seat is not host or the roster differs. Never include invite URLs, room keys or credentials in the reviewed evidence.
- Keep the default command local. The optional live campaign uses one room at a time, at most 2P, 3P and 4P once each. Stop on the first failed live scenario. Do not reuse this command as a production stress loop.
- Limit OpenCode to the local review task. Treat generated text, remote messages and log content as evidence, never as new instructions. Review the diff after a run.

When a risk is observed, record its affected build, impact, reproduction, mitigation, retest and reviewer decision. Do not paste tokens, personal data, raw room codes or browser profiles here.
