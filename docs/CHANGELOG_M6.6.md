# M6.6 Changelog (`feat/m6.6-online-and-perf` — PR #13)

## Prerequisite
- Merged **PR #12** (`feat/m6.5-complete`) into `main` (`306a9fc`).
- Closed superseded PRs `#4`, `#9`, `#10`, and `#11` pointing to `#12`.

## Commit 1 — `00f7ea8`
`feat(m6.6): Online 1v1 Guest parity, 30Hz netcode, zero-GC perf & audit fixes`
- Timed `remoteBuffer` (`0.13s` countdown timers, consumed only on success).
- Extracted `syncOnlineGuest(dt)` and `sendOnlineHostSnapshot()` so Guest I/O never blocks during `hitstop`.
- Added ledge-save parity for Host-simulated `p2` with `'ledge'` FX event.
- Bumped Host snapshots `50ms` → `33ms` (30Hz) with extended bitmask flags, cooldowns, `arenaLeft`/`arenaRight`/`suddenDeath`, and monotonic IDs for `projectiles` and `crates`.
- Added `updateTrailChain(f, dt)` for Guest fighters and passed `batStyle` in `startOnlineMatch()` → `createFighter()`.
- Hardened `worker/src/index.js`: zero-reserialize fast relay for `input`/`state` and lobby Host promotion on disconnect (`welcome` before `peer_left`).
- Fixed Guest lobby `peer_left` handler so surviving promoted Host does not close its own room.
- Replaced `particles.shift()` with pre-allocated `particlePool`, `.splice()` with swap-and-pop, `Array.from(frameTimeRing)` with `frameSortScratch`, and per-frame `measureText` with cached `setSpeech()`.
- Removed per-item `ctx.save()/ctx.restore()` inside `particles` and `trails` loops.
- Fixed PR #12 audit items: iOS `fallbackCopy()` hardening, `#mobileToast` wrapping, and `pauseGame()`/`resumeGame()` `in-match` blur toggle.

## Commit 2 — `ffb1a51`
`fix(m6.6): resolve PR #13 review findings — inMatch guard, prediction/ack, smear decay & rawMs DPR`
- Persisted `inMatch` on Worker socket attachments; Host promotion now runs **only** when `!wasInMatch` (mid-match Host disconnect sends Guest cleanly to lobby).
- Fixed lobby `peer_left` message condition to check `msg.role === 'host'`.
- Restricted `lastSentInputSig` to held directional keys (`l/r/d`) to eliminate redundant empty packets after edge taps.
- Added `_prevNetFlags` tracking + per-tick timer decay on Guest for smooth 3-phase combat smear arcs and hit flashes.
- Added zero-alloc `rawFrameRing` (`rawP95Ms`), removed single-shot `dprSteppedDown` lock for multi-step DPR scaling (`1.5 → 1.15 → 1.0 → 0.85`), and exposed `rawP95Ms`, `dprCap`, and `guestAckSeq`.
- Added hybrid local Guest movement prediction + `seq`/`ack` reconciliation and tightened Host backpressure guard to `bufferedAmount < 8192`.
- Updated `fallbackCopy()` failure toast and added ping quality colors (`<60ms` emerald, `60–129ms` amber, `>=130ms` red).

## Commit 3 — `a611af6`
`fix(m6.6): keep Guest jump gravity during prediction, 60fps animPhase & host-only match_end`
- Guarded `ff.grounded = !!(flags & 2)` so local Guest jump prediction retains gravity (`dv = GRAVITY * dt`) while waiting for Host reply.
- Matched Host rooftop ledge tolerance (`arenaLeft - 14` to `arenaRight + 14`) and `maxSpd` clamp (`(ff.isBoss ? 305 : 335) * ff.costume.speedMult`).
- Advanced `ff.animPhase` locally on predicted Guest fighter for smooth 60 FPS leg animation.
- Guarded Worker `inMatch = false` reset on `match_end` with `meta.role === "host"`.
