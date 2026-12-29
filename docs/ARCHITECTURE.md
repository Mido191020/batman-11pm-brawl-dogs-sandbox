# Architecture Overview

## High-Level Topology

```text
+-----------------------------------+       WebSocket (JSON)       +----------------------------------+
| Browser Client (index.html)       | <--------------------------> | Cloudflare Worker                |
| - Canvas 2D 60Hz Fixed-Timestep   |   ?ws= override supported    | worker/src/index.js              |
| - Zero-CDN CSS / SVG / Web Audio  |                              | - GET /health                    |
| - Pre-allocated Particle Pool     |                              | - WS  /room/:code (4-8 alnum)    |
| - Hybrid Online Guest Prediction  |                              | - Durable Object: BrawlRoom      |
| - Service Worker (sw.js)          |                              | - Zero timers (Hibernation safe) |
+-----------------------------------+                              +----------------------------------+
```

## Client (`index.html`)

### 1. Fixed-Timestep Loop & Interpolation
- `FIXED_DT = 1 / 60` (`16.67ms`).
- `frameDt` is clamped to `0.10s` (spiral-of-death guard).
- Inside `loop(now)`:
  - When `gameState === 'playing'`, consumes `accumulator` in `FIXED_DT` steps via `update(FIXED_DT)` and increments `totalFixedTicks`.
  - Computes `alpha = accumulator / FIXED_DT` and passes it to `draw(alpha)`.
  - Previous entity coordinates (`prevX`, `prevY`) are snapshotted at the top of `update(dt)` for smooth interpolation across 60/90/120/144Hz displays.

### 2. Fighter Rig & Verlet Trail Chain
- `createFighter(opts)` initializes fighter physics, combat timers, `speechWidth`, `batEars`, `batEmblem`, `batTrim` (honoring `opts.batStyle` in Online 2–4P), and a 4-node Verlet spring `trailChain` for flowing capes/hair/whip/scarf.
- `updateTrailChain(f, dt)` is shared by local/Host fighters **and** Online Guest fighters.
- `setSpeech(f, text, duration)` caches `f.speechWidth = ctx.measureText(text).width + 12` once on assignment instead of calling `measureText` every frame.

### 3. VFX & Audio
- **Particle Pool**: Fixed pre-allocated `particlePool` of reusable objects (`MAX_PARTICLES = IS_COARSE_POINTER ? 48 : 90`) with `particleCount` and rolling overwrite cursor `particleOverwriteIdx`.
- **Trails, Popups, Ring Beams**: O(1) swap-and-pop removal (`arr[i] = arr[arr.length - 1]; arr.pop()`). `MAX_TRAILS = IS_COARSE_POINTER ? 12 : 24`.
- **Web Audio**: Procedural synthesis using a pre-allocated 1.5s white-noise buffer and oscillator envelopes. Recorded music from `assets/audio/` plays on top: `syncLocalBgm()` keeps the lobby list or the fight track running, and the synthesised music takes over when a file cannot load.
- **Canvas Hygiene**: `shadowBlurCount === 0`; `particles` and `trails` draw loops avoid per-item `ctx.save()/ctx.restore()` and reset `ctx.globalAlpha = 1` once after each loop.

### 4. HUD & Overlays
- `buildHudNodes()` constructs fighter HUD cards once via `document.createElement`; `updateHudPills()` mutates `textContent` / `style.transform` only when values change (`hudInnerHtmlCount === 0`).
- `body.in-match` disables expensive backdrop blurs during active combat. `pauseGame()` removes `in-match` so `#pauseOverlay` keeps its crisp blur; `resumeGame()` re-adds it.
- `#mobileToast` uses `max-w-[92vw] text-center leading-snug` so iOS fullscreen tips wrap cleanly on `375px` viewports.
- `fallbackCopy()` sets `readonly`, `fontSize = '16px'`, `focus({ preventScroll: true })`, `setSelectionRange`, and checks `document.execCommand('copy')` return value before showing success.

## Service Worker & PWA (`sw.js`, `manifest.json`)
- Cache name: `batman-11pm-v2`.
- Precached assets: `['./', './index.html', './manifest.json']`.
- Strategy: Network-first with 3500ms timeout for same-origin `GET` requests, falling back to cache or `503 Offline`.
- Manifest icon: inline SVG Batman oval (`data:image/svg+xml`).

## Server (`worker/src/index.js`)
- Default export handles `OPTIONS` CORS preflight, `GET /health`, and `GET /room/:code` WebSocket upgrades routed to `env.ROOMS.get(env.ROOMS.idFromName(code))`.
- `BrawlRoom` Durable Object accepts up to 4 WebSockets (`p1`–`p4`) using `this.ctx.acceptWebSocket(server)` (Hibernation API) and persists metadata via `ws.serializeAttachment(...)`:
  ```json
  { "pid": "p1|p2|p3|p4", "role": "host|guest", "code": "ABCD", "name": "...", "suit": "...", "batStyle": { "ears": "...", "emblem": "...", "trim": "..." }, "inMatch": false }
  ```
- Room codes are sanitized to uppercase alphanumeric, length 4–8.
- A 5th client receives `{ "type": "error", "message": "Room is full" }` and close code `1008`.
