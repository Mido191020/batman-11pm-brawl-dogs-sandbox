# The Real Batman — 11:00 PM Rooftop Brawl

A single-file, zero-CDN 2D rooftop platform brawler built for **PC and Mobile** — featuring **Mido (Batman)** vs **Malak (Catwoman)**, 4-player rooftop brawls, a 5-chapter Story Mode (Beta), and live Online 1v1 Rooms powered by Cloudflare Workers + Durable Objects.

## Live Links
- **GitHub Pages:** https://mido191020.github.io/batman-11pm-brawl/
- **Google Sites Embed:** https://sites.google.com/view/batmanmformaloky/full-page-embed

## Highlights
- **Dynamic Persona POV (`Mido` vs `Malak`):**
  - Pick **Mido** for classic **Batman Midnight Gold** (`THE REAL BATMAN`, Bat-Signal, scalloped cape).
  - Pick **Malak** for **Catwoman Midnight Rose/Pink** (`THE REAL CATWOMAN`, pink Cat-Signal, plum-midnight sky, pointed cat ears, reflective pink goggles, and animated whip/tail — preserved across all Locker suits).
- **4 Game Modes:**
  - **Tournament:** 4-Batman Semi-Final → 1v1 Grand Final (guaranteed `Mido ↔ Malak` pairing).
  - **1 vs All (Crown Steal):** Chaotic 60s rooftop brawl to steal and hold the Crown.
  - **Story (Beta) — Road to 11:00 PM:** 5 escalating chapters culminating in a 2-phase 11:00 PM Overdrive boss fight (`👑 Midnight Legend` badge + Story Ending PNG Card).
  - **Online 1v1 (`?room=XXXX`):** Shareable 4-char room codes, host-authoritative 20Hz snapshots, Guest combat FX/SFX sync, live ping pill, and 1-tap Online Rematch.
- **Zero-CDN Single-File Architecture:** Everything runs out of `index.html` with inlined CSS (`#offlineTailwind`), Base64 portraits, procedural Web Audio SFX, and native browser WebSockets.

## Controls
- **PC:** `A/D` or `←/→` Move · `W/↑/Space` Jump (release for jump-cut) · `Shift/V` Dash · `J/Z/Enter`/Left-Click Hit · `K/X`/Right-Click Parry · `E/L/C` Batarang · `Q` Surge
- **Mobile:** Clean left-thumb Virtual Analog (with Up-Flick Jump) or D-Pad + curved 5-button right-thumb arcade arc (`HIT`, `JUMP`, `PARRY`, `DASH`, `RANG` + contextual `SURGE`).

## Local Setup & Online Worker Deploy
1. Open `index.html` directly in any browser (or serve locally with `npx serve .`).
2. To run or deploy the Cloudflare Durable Objects room relay:
   ```bash
   cd worker
   npx wrangler login
   npx wrangler deploy
   ```
3. For local Worker testing (`npx wrangler dev`), append `?ws=ws://127.0.0.1:8787` to the game URL.
