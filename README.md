# 11:00 PM Rooftop Brawl

A zero-CDN, single-file HTML5 2D rooftop platform brawler (1–4 players, PC & Mobile) featuring 60 Hz fixed-timestep physics, procedural Web Audio SFX/music, Cloudflare Workers + Durable Objects online multiplayer rooms, and a 20-check automated verification suite.

[![Verify CI](https://github.com/Mido191020/batman-11pm-brawl-dogs-sandbox/actions/workflows/full-auto-verify.yml/badge.svg)](https://github.com/Mido191020/batman-11pm-brawl-dogs-sandbox/actions/workflows/full-auto-verify.yml)

![Four Fighters Gameplay Preview](./docs/report-2026-12-29/four-fighters.png)

## Play Live
- **GitHub Pages:** https://mido191020.github.io/batman-11pm-brawl-dogs-sandbox/
- **Onvo:** Also published and playable on **Onvo**

---

## Architecture & Multiplayer Flow

The entire client (HTML, CSS, Canvas 2D renderer, 60 Hz physics loop, procedural Web Audio synthesizer, and WebSocket client) ships inside a single self-contained `index.html` with zero external CDN dependencies. Online 2–4 player rooms synchronize over Cloudflare Workers + Durable Objects using 30 Hz host-authoritative snapshots.

```mermaid
flowchart LR
    subgraph Client["Single-File Client (index.html)"]
        Input["PC Keyboard / Mobile Touch"] --> Physics["60 Hz Fixed-Timestep Physics"]
        Physics --> Render["Canvas 2D + Adaptive DPR"]
        Physics --> Audio["Procedural Web Audio SFX/Music"]
    end

    subgraph Online["Cloudflare Edge (worker/src/index.js)"]
        DO["Durable Objects Room Relay (?room=XXXX)"]
    end

    Client <-->|"WebSocket · 30 Hz Host-Authoritative Snapshots + ackByPid"| DO
```

---

## Key Features
- **Zero-CDN Single File:** Open `index.html` directly from disk or any static host — no bundler, no framework, no external runtime requests.
- **4 Game Modes:**
  - **Tournament:** 4-fighter Semi-Final into 1v1 Grand Final.
  - **1 vs All (Crown Steal):** 60-second rooftop brawl to capture and hold the Crown.
  - **Story (Road to 11:00 PM):** 5 escalating chapters ending in a 2-phase boss fight.
  - **Online 2–4P (`?room=XXXX`):** 4-character room codes, 30 Hz host-authoritative snapshots, per-seat `ackByPid` pruning, Sudden Death tie-breakers, and guest FX/SFX sync.
- **9 Unlockable Suits & Difficulty Tiers:** `Rookie`, `Knight`, and `Legend (+50%)` offline; online locks to `Knight`.
- **Responsive 3-Device Controls:**
  - **PC:** `A/D` or `←/→` Move · `W/↑` Jump (release for short-hop) · `Space/J/Z/Enter`/Left-Click Hit · `K/X`/Right-Click Parry · `Shift/V` Dash · `E/L/C` Batarang · `Q` Surge
  - **Mobile:** Virtual Analog (with Up-Flick Jump) or D-Pad + 5-button arcade arc.

---

## Engineering & Verification Pipeline

All changes are verified by automated suites (no manual-only testing):

```bash
# Run all 20 verification gates (unit/VM suites, fuzzer, 1000-step DST room sim, 23-mutant gate, perf budget)
node scripts/verify_all.cjs

# Run 20 Hz Playwright 4-player bot playtest across desktop & mobile viewports
node tests/playtest_bots.cjs --mode=all --players=4
```

- **Measured Frame Budget:** JS simulation work stays under `<1 ms` p95 on desktop (`~6 ms` on throttled mobile) with adaptive resolution scaling (`adaptResolution()`).

---

## Local Development & Worker Deployment

1. **Run client locally:** Open `index.html` directly in any browser (or run `npx serve .`).
2. **Deploy Cloudflare Durable Objects relay:**
   ```bash
   cd worker
   npx wrangler login
   npx wrangler deploy
   ```
3. **Local Worker testing:** Run `npx wrangler dev` inside `worker/` and open `http://localhost:3000/?ws=ws://127.0.0.1:8787`.

---

## Documentation
- [Architecture](./docs/ARCHITECTURE.md) · [Netcode](./docs/NETCODE.md) · [Performance](./docs/PERFORMANCE.md) · [Runbook](./docs/RUNBOOK.md) · [QA Guide](./docs/OPENCODE_QA.md)
