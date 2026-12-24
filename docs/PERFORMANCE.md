# Performance Engineering & Verified Telemetry

## Zero-GC Optimizations (M6.6)
1. **Pre-Allocated Particle Pool**:
   - Fixed array `particlePool` sized `MAX_PARTICLES` (`48` on coarse/mobile pointers, `90` on desktop).
   - Reference swap on deactivation (`particleCount--`, swap slot `i` with `particleCount`), rolling overwrite cursor `particleOverwriteIdx` when full — zero `shift()`, zero allocations.
2. **O(1) Swap-and-Pop VFX Loops**:
   - Replaced `.splice(i, 1)` in `popups`, `trails`, and `ringBeams` update loops (both `gameover`/`transition` and main match loops).
   - `trails` capped at `MAX_TRAILS` (`12` mobile / `24` desktop).
3. **Zero-Allocation Telemetry Sort**:
   - `frameSortScratch = new Float32Array(120)` used with `.subarray().set()` + in-place typed-array `.sort()` for both `workMs` (`frameP50Ms`, `frameP95Ms`, `frameMaxMs`) and `rawMs` (`rawP95Ms`).
4. **Canvas State & Text Caching**:
   - `setSpeech(f, text, duration)` caches `f.speechWidth` once on change.
   - Removed per-item `ctx.save()` / `ctx.restore()` inside `particles` and `trails` draw loops (single `ctx.globalAlpha = 1` reset after each loop).
   - `shadowBlurCount === 0`.

## Adaptive Frame-Pacing & Quality Scaler
- Tracks two rolling 120-frame ring buffers:
  - `frameTimeRing` (`workMs`, JS CPU time)
  - `rawFrameRing` (`rawMs`, actual frame-to-frame time including GPU/iframe pacing; ignores `rawMs > 120ms` tab switches).
- When `gameState === 'playing'` and `(rawP95Ms > 22 || frameP95Ms > 18)` for `>= 2.0s`:
  - Enables `perfLowMode = true` (cuts rain streaks `36 → 16`, halves `spawnBurst` count).
  - Multi-step `dprCap` downgrade: `1.5 → 1.15 → 1.0 → 0.85` floor, with a `2.5s` cooldown (`dprSlowSec = -0.5`) between steps.
  - Resizes canvas via `resizeCanvas()`.

## Verified Benchmark Telemetry

### Static Checks (`a611af6`)
- `node --check index.html <script>`: PASS
- `node --check sw.js`: PASS
- `node --check worker/src/index.js (.mjs)`: PASS
- `externalHttpUrls`: `0`
- `missingDomIds`: `0`
- `workerZeroTimers`: `true`
- `shadowBlurCount`: `0`
- `leftover particles.shift`: `0`
- `leftover Array.from(frameTimeRing`: `0`
- `leftover (popups|trails|ringBeams).splice`: `0`

### Desktop 4P Live Match (5s, `1280×720`, DPR `1.5`)
- `p50Ms`: `1.1`
- `p95Ms`: `3.6`
- `maxMs`: `21.5`
- `avgFrameMs`: `2.56`
- `totalFixedTicks`: `303`
- `hudInnerHtmlCount`: `0`
- `hudRedrawCount`: `4`
- `platformCount`: `0`
- `errors`: `0`

### Mobile `390×844` @ 4× CPU Throttle (5s)
- `p50Ms`: `2.8`
- `p95Ms`: `6.2`
- `rawP95Ms`: `16.8`
- `maxMs`: `14.1`
- `hudInnerHtmlCount`: `0`
- `errors`: `0`

### Mobile Viewport Regression
| Viewport | `scrollWidth === innerWidth` | `clipped` | Special Check |
| --- | --- | --- | --- |
| `390×844` | `true` (`390`) | `[]` | — |
| `375×667` | `true` (`375`) | `[]` | `#mobileToast`: `left: 94, right: 281, width: 188, inside: true` |
| `844×390` | `true` (`844`) | `[]` | — |

### Adversarial 2-Browser Online 1v1 E2E (2 separate Chrome processes)
- **Lobby Host Disconnect (`A1`)**: Guest promoted (`role: "host"`, `startHidden: false`).
- **Lobby Guest Disconnect (`A2`)**: Original Host stayed `host` without false `"Host left"` status.
- **Mid-Match Host Disconnect (`B`)**: `playing/guest` → `lobby/null` (`pass: true`).
- **80ms RTT + 400ms Stall Recovery (`C`)**: `relayedInputs: 10`, `lastSeqSeen: 10`, `lastAckSeen: 10`, `guestAckBefore: 10`, `guestAckAfter: 10`, `recoveredStatesDelta: 9`, `hostErrors: 0`, `guestErrors: 0`.
- **Guest Jump Gravity Prediction Check (`a611af6`)**:
  - `tick1`: `grounded: false, vy: -590, y: 410.17`
  - `tick2`: `grounded: false, vy: -564.33, y: 400.76` (`dv: +25.67 === GRAVITY * dt`)
  - `tick3` (stale `isNewSnap` with `flags & 2`, rising `vy < 0`): `grounded: false, vy: -538.67` (`pass: true`).
