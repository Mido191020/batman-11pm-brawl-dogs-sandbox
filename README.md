# The Real Batman — 11:00 PM Rooftop Brawl

A 2D rooftop platform brawler that ships as one `index.html`: no CDN, no framework, no build step. Mido (Batman) vs Malak (Catwoman), 1–4 players, on PC and Mobile, with online rooms on Cloudflare Workers + Durable Objects. The 11:00 PM siren is a countdown, not a mood.

## Live Links
- **Play the game (dogs-sandbox, LIVE):** https://mido191020.github.io/batman-11pm-brawl-dogs-sandbox/
- **Sandbox source repo:** https://github.com/Mido191020/batman-11pm-brawl-dogs-sandbox
- **Production:** https://mido191020.github.io/batman-11pm-brawl/

## What Makes It Different
- **One file, zero CDN.** All CSS (`#offlineTailwind`), Base64 portraits, procedural Web Audio SFX/music and native browser WebSockets live inside `index.html`. Open it from disk and it runs.
- **Gate is real, not decorative.** `node scripts/verify_all.cjs` runs 20 checks — unit/VM suites, real-code fuzzer, 1000-step DST room sim, 23-mutant real-code gate (23/23 killed), static perf budget — and reports green.
- **Three-device black-box tested.** Mobile 320–430px (portrait + landscape), Tablet 768–1180px, PC 1280px+; bot playtest drives offline, mobile 390×844 quick-tap jump and 4P online (`node tests/playtest_bots.cjs --mode=all --players=4`).
- **Measured, not claimed.** JS simulation work stays tiny (workP95 <1 ms desktop, ~6 ms throttled mobile); frame-time spikes trace to compositor/GPU stalls and mid-match `adaptResolution()` reallocations, not the 60 Hz fixed-timestep physics.
- **Persona POV is a real mode.** Pick **Mido** — Batman Midnight Gold (`THE REAL BATMAN`, Bat-Signal, scalloped cape). Pick **Malak** — Catwoman Midnight Rose/Pink (`THE REAL CATWOMAN`, pink Cat-Signal, plum-midnight sky, pointed ears, reflective pink goggles, animated whip/tail).
- **9 free suits, no duplicates.** `5 Batman + 4 Batwoman`, all unlocked, custom cowl ears, bat emblem, accent trim. Offline matches guarantee no two fighters wear the same suit. Goth-Coins buy **Cosmetic Flair** (`Gold Aura Trim`, `Neon Cyan Trim`, `Crimson Trim`, `KO Ring Burst`, `Night Watch Title`).
- **Difficulty:** `Rookie`, `Knight`, `Legend +50%` (bonus Goth-Coins) in the lobby; online locks to `Knight`.
- **4 Game Modes:**
  - **Tournament** — 4-Batman Semi-Final → 1v1 Grand Final (guaranteed `Mido ↔ Malak` pairing).
  - **1 vs All (Crown Steal)** — 60s rooftop brawl to steal and hold the Crown.
  - **Story — Road to 11:00 PM** — 5 escalating chapters into a 2-phase 11:00 PM Overdrive boss fight (`👑 Midnight Legend` badge + Story Ending PNG Card).
  - **Online 2–4P (`?room=XXXX`)** — 4-char room codes, host-authoritative **30Hz** snapshots, per-seat `ackByPid` pruning, 2–4P Sudden Death tie-breakers, Guest combat FX/SFX sync.

## Controls
- **PC:** `A/D` or `←/→` Move · `W/↑` Jump (release for short-hop) · `Space/J/Z/Enter`/Left-Click Hit · `K/X`/Right-Click Parry · `Shift/V` Dash · `E/L/C` Batarang · `Q` Surge
- **Mobile:** Virtual Analog (with Up-Flick Jump) or D-Pad + curved 5-button right-thumb arcade arc (`HIT`, `JUMP`, `PARRY`, `DASH`, `RANG` + contextual `SURGE`).

## Engineering
- **Zero-CDN single file** — no external http(s) requests, no framework, no build. `index.html` runs from disk or any static host.
- **Procedural Web Audio** — SFX and music synthesized in-browser; lobby playlist sequencer runs `dk1 → dk2 → gotham_intro`.
- **Fixed-timestep 60 Hz physics** with adaptive DPR (`adaptResolution()`) for quiet chrome on 3-device viewports.
- **Host-authoritative netcode** — 30Hz snapshots, `ackByPid` per-seat pruning, Guest FX/SFX sync, 2–4P Sudden Death tie-breakers.

## Local Setup & Online Worker Deploy
1. Open `index.html` directly in any browser (or serve locally with `npx serve .`).
2. To run or deploy the Cloudflare Durable Objects room relay:
   ```sh
   cd worker
   npx wrangler login
   npx wrangler deploy
   ```
3. For local Worker testing (`npx wrangler dev`), open from `localhost` or `127.0.0.1` and append `?ws=ws://127.0.0.1:8787`. Production restricts remote `?ws=` to `wss://batman-11pm-rooms.at744245.workers.dev`.

## QA & Verification
- `node scripts/verify_all.cjs` — 20 checks: unit/VM suites, real-code fuzzer, 1000-step DST room sim, 23-mutant real-code gate, static perf budget, PR risk review; regenerates `docs/CODE_GRAPH.md`.
- `node tests/playtest_bots.cjs --mode=all --players=4` — 20 Hz Playwright Reflex Bot playtester (4 personas, offline + mobile 390×844 quick-tap jump check, 4P online harness).
- `node scripts/playtest.cjs local 9 15` (or `.\scripts\playtest.ps1 -Mode local -Runs 9 -Seconds 15`) — automated local/mobile/network/live playtest campaigns. See [docs/OPENCODE_QA.md](./docs/OPENCODE_QA.md).

## Docs
- [Handoff.md](./Handoff.md) · [Implementation.md](./Implementation.md) · [Security_issues.md](./Security_issues.md) · [Test_scenarios.md](./Test_scenarios.md)
- [docs/CODE_GRAPH.md](./docs/CODE_GRAPH.md) · [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) · [docs/PERFORMANCE.md](./docs/PERFORMANCE.md) · [docs/NETCODE.md](./docs/NETCODE.md) · [docs/RUNBOOK.md](./docs/RUNBOOK.md)
