# Phase 09 — Verified Fixes & 2–4 Player Spec (for Agy)

Apply these fixes on a new branch `agy/09-verify-and-4p` created from `origin/codex/08-art-suits-story` (`2aaeea5`). Never touch `main`.

## 1. Gameplay Feel & Smoothness Fix (`index.html`) — Fix First!
1. **Fix "Heavy / Short-Cut Jump" on Quick Taps (`releaseJumpCut` ~L3692 & `update()` ~L5297)**:
   - Currently, if a player taps Jump (`W` / `ArrowUp` / `#tJump`) quickly while `inputBuffer.jump > 0`, `releaseJumpCut()` sets `inputBuffer.cut = cutWindow`. On the next tick, `tryJump(f)` sets `f.vy = -650` and clears `buffer.jump = 0`, and the very next line (`if (buffer.cut && !buffer.jump)`) immediately halves `f.vy` to `-325` on Frame 0 (reducing jump height to 25%).
   - **Fix**: Never cut `f.vy` on the same tick `tryJump(f)` fires, and only apply a gentler cut (e.g. `0.68` instead of `0.50`) after the player has been airborne for at least a short grace window (or restore `main`'s crisp tap-for-full-jump behavior offline, keeping `cut` only for genuine mid-air releases). Also remove `el.addEventListener('pointerleave', up)` from `#tJump` (~L3912) so slight thumb drift on mobile does not kill jump height.
   - Keep `tests/review_fixes.cjs` (`cut` decay/history) passing.
2. **Fix Mid-Match Micro-Stutter (`adaptResolution` ~L7366)**:
   - Currently, `adaptResolution(dt)` steps DPR down when `rawP95Ms > 22` and steps it back up after 8s, calling `resizeCanvas()` during active combat (which clears the backing store and causes visible micro-stutter).
   - **Fix**: Allow at most a one-way step-down during an active match (never oscillate up/down mid-match); defer stepping DPR back up until `gameState !== 'playing'` (lobby / between matches).

## 2. Service Worker Hardening (`sw.js`)
- Add a 3500ms `AbortController` timeout around `fetch(request, ...)` so lie-fi networks fall back cleanly to cache.
- Guard cache writes with `response.status === 200 && !response.redirected && response.type !== 'opaque' && response.type !== 'error'` — **NEVER** use `response.type === 'basic'` (it breaks Node `new Response(...)` in `tests/cache.cjs`, whose `.type` is `'default'`).
- Keep invite query strings stripped from cache keys.

## 3. Worker Hardening & 2–4 Player Online Scaling (`worker/src/index.js` + `index.html`)
- **Hardening**:
  - Enforce a 4 KB inbound WebSocket payload cap (`if (typeof message !== "string" || message.length > 4096) return;`).
  - Keep canonical `batStyle` keys: `ears`, `emblem`, `trim` (NOT `id/accent/cape/suit/rim/cowl`).
  - Filter `!m.disconnected` consistently in `getRoomPlayers()`, `start`, and `match_end`.
  - Block host `start` when fewer than 2 active connected players are in the room.
  - Allowlist guest `event` kinds using canonical `"rematch_req"` (e.g. `new Set(["emote", "rematch_req"])`, NEVER `"rematch_ready"`).
  - Zero `setTimeout` / `setInterval` timers in `worker/src/index.js`.
- **2–4 Player Scaling**:
  - Scale room capacity from 2 to 2–4 active fighters (`host` + up to 3 guests), leveraging the 2–4 player HUD/roster layout already prepared in `codex/08-art-suits-story` (`logs/phase-08.md`).
  - Extend `tests/relay.cjs`, `tests/fuzz_real_code.cjs`, and `tests/mutation_real_gate.cjs` for 3–4 player rooms and verify `node scripts/verify_all.cjs` passes 100%.
