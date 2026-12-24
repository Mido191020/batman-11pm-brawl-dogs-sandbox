# Phase 0 — baseline and release guardrails

The baseline is the open PR #13 head a611af6. main was 306a9fc at inspection. The phases form a draft stack with each diff based on the previous branch. There is no production action in these checks.

## Five whys
1. Why did the release need a check? The top-level control instructions disagree with the actual Space binding.
2. Why is that significant? A player trying to jump can punch instead.
3. Why could that pass a syntax check? Both actions are valid JavaScript.
4. Why could a successful lobby load miss other regressions? Arena geometry and the price of an individual suit are data in the client.
5. Why use negative controls? An assertion that accidentally scans the wrong table can report success on a broken build.

## Changes and evidence
Run `node tests/phase0.cjs` at the repository root on Node 24 before and after each phase. The check parses client scripts, service worker, module worker and manifest, checks literal DOM references, remote URL patterns, HUD writes, Worker timers, key and mouse mappings, all nine IDs with both costs zero, and all three empty rooftop layouts. In-memory mutations add one paid suit and one vent. Both must be rejected. The baseline file matched git blob a3b37fa1d22cd4cff4b84bfa4715db6f6492c83f and passed.

These are source checks. They cannot prove event routing, hardware performance or multiplayer fairness. Run browser checks with Chrome and a locally resolvable Playwright package. Use NODE_PATH for a shared installation. No new game dependency is required.

## Acceptance sequence
1. Check portraits and poses in both directions and the Batman identity in the lobby and manifest.
2. Compare identical inputs after host receipt at 60 Hz, with the bot as a negative control.
3. Check raw intervals including stalls and distinguish them from CPU work. Target a 20 ms p95 on a 60 Hz reference PC, under 1% above 33.3 ms. A short headless run cannot certify hardware.
4. Compare collision and active swing timing within one simulation step.
5. Inspect nine locker cards and the live fighters on all three arenas.
6. Exercise two processes at added delay, including a delivery stall, rematch and disconnect.
7. Reject clipped controls at 390×844, 375×667 and 844×390. Physical device checks remain separate.

Keep each phase's log, test and product changes together. Run git diff --check before submission. If a check fails, retain the evidence and isolate the change on its branch.
