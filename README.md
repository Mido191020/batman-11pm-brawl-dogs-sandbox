# The Real Batman — 11:00 PM Rooftop Brawl

A single-file, zero-CDN 2D rooftop platform brawler built for **PC and Mobile** — featuring **Mido (Batman)** vs **Malak (Catwoman)**, 4-player rooftop brawls, a 5-chapter Story Mode, and live Online 2–4P Rooms powered by Cloudflare Workers + Durable Objects.

## Live Links
- **Play the game (dogs-sandbox, LIVE):** https://mido191020.github.io/batman-11pm-brawl-dogs-sandbox/
- **Sandbox source repo:** https://github.com/Mido191020/batman-11pm-brawl-dogs-sandbox
- **Production:** https://mido191020.github.io/batman-11pm-brawl/

## Highlights
- **Dynamic Persona POV (`Mido` vs `Malak`):**
  - Pick **Mido** for classic **Batman Midnight Gold** (`THE REAL BATMAN`, Bat-Signal, scalloped cape).
  - Pick **Malak** for **Catwoman Midnight Rose/Pink** (`THE REAL CATWOMAN`, pink Cat-Signal, plum-midnight sky, pointed cat ears, reflective pink goggles, and animated whip/tail).
- **9 Free Suits + Unique-Suit Rule + Cosmetic Flair Shop:**
  - All 9 suits (`5 Batman + 4 Batwoman`) are free and unlocked, with custom cowl ears, bat emblem, and accent trim.
  - Offline matches guarantee no two fighters wear the same suit.
  - Spend earned **Goth-Coins** in the **Cosmetic Flair Shop** (`Gold Aura Trim`, `Neon Cyan Trim`, `Crimson Trim`, `KO Ring Burst`, `Night Watch Title`).
- **Difficulty Levels:** Choose **`Rookie`**, **`Knight`**, or **`Legend +50%`** (bonus Goth-Coins) in the lobby; online matches lock to `Knight` for fairness.
- **4 Game Modes:**
  - **Tournament:** 4-Batman Semi-Final → 1v1 Grand Final (guaranteed `Mido ↔ Malak` pairing).
  - **1 vs All (Crown Steal):** Chaotic 60s rooftop brawl to steal and hold the Crown.
  - **Story — Road to 11:00 PM:** 5 escalating chapters culminating in a 2-phase 11:00 PM Overdrive boss fight (`👑 Midnight Legend` badge + Story Ending PNG Card).
  - **Online 2–4P (`?room=XXXX`):** Shareable 4-char room codes, host-authoritative **30Hz** snapshots, per-seat `ackByPid` pruning, 2–4P Sudden Death tie-breakers, and Guest combat FX/SFX sync.
- **Zero-CDN Single-File Architecture:** Runs directly from `index.html` with inlined CSS (`#offlineTailwind`), Base64 portraits, procedural Web Audio SFX/music, and native browser WebSockets.

## Controls
- **PC:** `A/D` or `←/→` Move · `W/↑` Jump (release for short-hop) · `Space/J/Z/Enter`/Left-Click Hit · `K/X`/Right-Click Parry · `Shift/V` Dash · `E/L/C` Batarang · `Q` Surge
- **Mobile:** Virtual Analog (with Up-Flick Jump) or D-Pad + curved 5-button right-thumb arcade arc (`HIT`, `JUMP`, `PARRY`, `DASH`, `RANG` + contextual `SURGE`).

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
- `node scripts/verify_all.cjs` — Runs unit/VM suites, real-code fuzzer, 1000-step DST room sim, 23-mutant real-code gate, static perf budget, PR risk review, and regenerates `docs/CODE_GRAPH.md`.
- `node tests/playtest_bots.cjs --mode=all --players=4` — 20 Hz Playwright Reflex Bot playtester (4 personas, offline + mobile 390×844 quick-tap jump check, 4P online harness).
- `node scripts/playtest.cjs local 9 15` (or `.\scripts\playtest.ps1 -Mode local -Runs 9 -Seconds 15`) — Automated local/mobile/network/live playtest campaigns. See [docs/OPENCODE_QA.md](./docs/OPENCODE_QA.md).

## Engineering Workflow & Docs
- [Handoff.md](./Handoff.md) · [Implementation.md](./Implementation.md) · [Security_issues.md](./Security_issues.md) · [Test_scenarios.md](./Test_scenarios.md)
- [docs/CODE_GRAPH.md](./docs/CODE_GRAPH.md) · [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) · [docs/PERFORMANCE.md](./docs/PERFORMANCE.md) · [docs/NETCODE.md](./docs/NETCODE.md) · [docs/RUNBOOK.md](./docs/RUNBOOK.md)
