# Batman 11:00 PM Rooftop Brawl — Documentation Hub

Complete local engineering documentation and project context for this repository.

## Documents

| File | Purpose |
| --- | --- |
| [CONTEXT.md](./CONTEXT.md) | Project overview, persona POV (`Mido` / `Malak`), live links, branch/PR state, and locked invariants. |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Single-file Zero-CDN engine design, fixed-timestep loop, rendering, PWA/SW, and Worker topology. |
| [NETCODE.md](./NETCODE.md) | Online 2–4P protocol, message schemas, bitmask flags, prediction/reconciliation, and `BrawlRoom` Durable Object rules. |
| [PERFORMANCE.md](./PERFORMANCE.md) | Zero-GC particle pool, adaptive `rawMs` DPR scaling, `perfLowMode`, and verified benchmark telemetry. |
| [CHANGELOG_M6.6.md](./CHANGELOG_M6.6.md) | Detailed commit-by-commit log for M6.6 (`00f7ea8`, `ffb1a51`, `a611af6`) and all review fixes. |
| [RUNBOOK.md](./RUNBOOK.md) | Local dev, static checks, Wrangler Worker deploy, testing flags, and merge checklist. |
| [CODE_GRAPH.md](./CODE_GRAPH.md) | Auto-generated living index of `index.html`, `worker/src/index.js`, `sw.js`, and `tests/`. |
| [OPENCODE_QA.md](./OPENCODE_QA.md) | Independent QA playtest assignment and operator campaign commands. |

## Repository Root Files
- `index.html` — Single-file Zero-CDN game client (HTML, inlined CSS, Base64 portraits, Web Audio SFX, Canvas 2D engine, Online 2–4P client).
- `worker/src/index.js` — Cloudflare Worker + `BrawlRoom` Durable Object WebSocket relay (zero timers, WebSocket Hibernation compliant).
- `sw.js` — Service worker (`batman-11pm-v2`) with network-first caching for offline play.
- `manifest.json` — PWA manifest with inline SVG Batman oval icon (`data:image/svg+xml`).
- `README.md` — Top-level repository overview.
