# Project Context & Locked Invariants

## Overview
- **Title:** The Real Batman — 11:00 PM Rooftop Brawl
- **Repo:** `Mido191020/batman-11pm-brawl`
- **Root:** `.` (repo root)
- **GitHub Pages:** `https://mido191020.github.io/batman-11pm-brawl/`
- **Online Relay Worker:** `wss://batman-11pm-rooms.at744245.workers.dev`

## Current Git & PR State (as of 2026-12-24)
- `main`: `caa1c15` (PR #23 merged).
- Active feature branch: `agy/09-verify-and-4p` (PR #22 — open, **not yet merged**).
- Untracked local folders (do **not** commit): `worker/.wrangler/`, `.omx/`, `scratch/`.

## Locked Invariants (Never Break)
1. **Single-File Zero-CDN `index.html`**: `0` external `http://` or `https://` URLs (scripts, fonts, CSS, or images). Only SVG namespace URIs (`http://www.w3.org/...`) are allowed.
2. **Flat Rooftops**: `platforms: []` and `vents: []` across active arenas (`platformCount === 0`).
3. **All 9 Suits Free**: `cost: 0, crownsReq: 0`; player Name and Suit are decoupled.
4. **PC Control Scheme**: `Space` = Punch, `↑` / `W` = Jump.
5. **Cloudflare Worker Zero-Timer Rule**: `worker/src/index.js` must contain **zero** `setTimeout` / `setInterval` calls to stay WebSocket Hibernation compliant.
6. **Zero-`innerHTML` Match HUD**: HUD counters/cards update via cached DOM node references (`hudInnerHtmlCount === 0`).
7. **M6.5 Mobile Layouts Intact**: Zero horizontal overflow and zero clipped visible controls at `390×844`, `375×667`, and `844×390`.

## Persona POV & Modes
- **Dynamic Persona POV**:
  - `Mido` → Batman Midnight Gold (`THE REAL BATMAN`, Bat-Signal, scalloped cape).
  - `Malak` → Catwoman Midnight Rose/Pink (`THE REAL CATWOMAN`, pink Cat-Signal, cat ears, goggles, animated whip/tail preserved across all suits).
- **Modes**:
  1. **Tournament**: 4-player semi-final → 1v1 grand final.
  2. **1 vs All (Crown Steal)**: 60s rooftop brawl.
  3. **Story — Road to 11:00 PM**: 5 chapters + 2-phase final boss overdrive.
  4. **Online 2–4P**: Host-authoritative 2–4 player rooms via shareable 4–8 char codes (`?room=XXXX`).

## Internal Diagnostics Handle
`window.__BATMAN_ENGINE__` (version: `M6.6-Perf-Netcode`) exposes read-only `getState()` telemetry:
- Match/online state: `gameState`, `roundStage`, `storyActive`, `onlineMode`, `onlineRole`, `onlineRoomCode`, `guestAckSeq`
- Arena/config: `arenaId`, `touchMode`, `batStyle`, `platformCount`, `activeCrates`
- Performance: `avgFrameMs`, `p50Ms`, `p95Ms`, `rawP95Ms`, `maxMs`, `dprCap`, `dpr`, `perfLowMode`, `totalFixedTicks`, `lastDrawAlpha`
- DOM/VFX: `hudInnerHtmlCount`, `hudRedrawCount`, `activeVfx`
