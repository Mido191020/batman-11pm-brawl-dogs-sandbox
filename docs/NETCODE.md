# Online 2–4P Netcode Specification

## Architecture: Host-Authoritative + Hybrid Guest Prediction
- **Host (`p1`)** runs full authoritative physics, combat, hitboxes, ring-outs, supply crates, and match clock at 60Hz fixed-timestep, and emits compact `state` snapshots at **30Hz (`33ms`)** (including per-seat `ackByPid` and 2–4P `suddenDeath` tie-breakers).
- **Guest (`p2`–`p4`)** never runs combat hit detection locally; instead it:
  1. Sends directional + edge-triggered `input` packets immediately with monotonic `seq`.
  2. Runs **hybrid local movement prediction** on its own fighter (`ff.isPlayer`) for 0-frame responsiveness.
  3. Reconciles against Host `state` snapshots (`ackByPid[pid]` / `ack`, teleport snap guard, smooth blend).
  4. Draws rivals a short, jitter-sized moment in the past, between two host snapshots (`guestSnaps`, `stepGuestPlayback`, `guestRemotePose`). Playback speed changes by at most 12%, so late packets cost delay and not jumps.
  5. Compares each snapshot with its **own past position** (`guestPastSelf`, using `ageByPid`) and eases the difference in. Its own punch and dash show at once.
  6. Extrapolates ID-matched `projectiles`, ID-matched `crates`, and Verlet `trailChain`.

## WebSocket Endpoint
- Production: `wss://batman-11pm-rooms.at744245.workers.dev/room/<CODE>`
- `?sid=<8-32 letters or digits>` is a random per-tab id. It lets a dropped player reclaim a seat. The Worker never sends it to other players. It is optional: older clients omit it.
- Local override: append `?ws=ws://127.0.0.1:<PORT>` to `index.html`.
- Max payload length enforced by Worker: `4096` bytes.

## Message Schemas

### Server → Client
- `welcome`: `{ type: "welcome", pid: "p1"|"p2", role: "host"|"guest", code: string }`
- `room_state`: `{ type: "room_state", code: string, players: Array<{ pid, role, name, suit, batStyle, playing }> }`
- `start`: `{ type: "start", arena: string, seed: number, players }`
- `resume`: `{ type: "resume", arena, seed, players }` to a guest that came back to its own running match
- `peer_back`: `{ type: "peer_back", pid }` to the others when that happens
- `pong`: `{ type: "pong", t: number }`
- `peer_left`: `{ type: "peer_left", role: "host"|"guest", pid, playing }`
- `error`: `{ type: "error", message: string }`

### Guest → Host (`input`, fast-relayed raw without re-serialization)
```json
{
  "type": "input",
  "seq": 42,
  "l": false, "r": true, "d": false,
  "j": true, "p": false, "pa": false, "da": false, "b": false, "s": false
}
```
- `heldSig` tracks **only** held directional keys (`l/r/d`) so one-shot edge presses (`j/p/pa/da/b/s`) never trigger a redundant follow-up packet.
- Edge presses bypass the `33ms` directional throttle and send immediately.
- Host stores incoming actions in timed **`remoteBuffer`** countdowns (`0.13s`, decremented by `dt`) and clears each slot **only** when the action actually succeeds.

### Host → Guest (`state`, 30Hz, fast-relayed raw, `bufferedAmount < 8192`)
```json
{
  "type": "state",
  "ack": 42,
  "t": 5683.3,
  "ageByPid": { "p2": 16 },
  "matchTime": 54.32,
  "arenaLeft": 110,
  "arenaRight": 890,
  "suddenDeath": 0,
  "fighters": [
    ["p1", 280, 420, 0, 0, 1, 0, 2, 35, 1.24, 3, 0.0, 0.0, 0.0]
  ],
  "projectiles": [
    [12, 410, 384, 690, 0, 3.14, "#facc15"]
  ],
  "crates": [
    [3, 520, 420, "surge", 1]
  ]
}
```

#### Fighter Row Indices
| Index | Field | Notes |
| --- | --- | --- |
| 0 | `id` | `'p1'` or `'p2'` |
| 1–2 | `x`, `y` | 1-decimal position |
| 3–4 | `vx`, `vy` | Rounded integer velocity |
| 5 | `facing` | `1` or `-1` |
| 6 | `damage` | Rounded percentage |
| 7 | `stocks` | Remaining lives |
| 8 | `surge` | Rounded 0–100 meter |
| 9 | `animPhase` | 2-decimal animation phase |
| 10 | `flags` | Bitmask (see table below) |
| 11 | `batarangCooldown` | 1-decimal seconds (drives Guest `#cdOverlay`) |
| 12 | `dashCooldown` | 1-decimal seconds (drives Guest `tDashBtn.on-cd`) |
| 13 | `parryCooldown` | 1-decimal seconds (drives Guest `tParryBtn.on-cd`) |

#### Fighter Flag Bitmask (`row[10]`)
| Bit | Value | Meaning |
| --- | --- | --- |
| 0 | `1` | `alive` |
| 1 | `2` | `grounded` |
| 2 | `4` | `attacking` (`attackTimer > 0`) |
| 3 | `8` | `parrying` (`parryTimer > 0`) |
| 4 | `16` | `dashing` (`dashTimer > 0`) |
| 5 | `32` | `stunned` (`stunTimer > 0`) |
| 6 | `64` | `invuln` (`invulnTimer > 0`) |
| 7 | `128` | `flashWhite` (`flashWhite > 0`) |
| 8 | `256` | `windup` (`attackWindup > 0`) |
| 9 | `512` | `titan` (`titanTimer > 0`) |
| 10 | `1024` | `surgeActive` (`surgeTimer > 0`) |
| 11 | `2048` | `tripleRang` |

### Events (`event`)
- `fx` (Host → Guest): `hit`, `parry`, `ko`, `surge`, `ledge`.
- `rematch_req` (Guest → Host): notifies Host opponent wants a rematch.
- `match_end` (Host → Guest): ends match on Guest and resets Worker `inMatch = false` (guarded by `meta.role === "host"`).

## Critical Netcode Guards
1. **Never Block Guest I/O During `hitstop`**: `syncOnlineGuest(dt)` runs before returning inside `if (hitstop > 0)`.
2. **Jump Gravity Guard in Guest Prediction (`a611af6`)**: While predicting local Guest movement, `ff.grounded` is **not** overwritten every tick from stale `flags & 2`. It only syncs on `isNewSnap` when `!hadLocalJump && ff.vy >= 0` (or on stun/KO/`>140px` snap).
3. **Combat Smear Decay**: Guest tracks `_prevNetFlags` per fighter, decays timers by `dt` every tick, and initializes durations (`0.16s` attack, `0.18s` parry, `0.14s` dash, `0.08s` flashWhite, `0.05s` windup) on `0 → 1` transitions.
4. **Mid-Match vs Lobby Disconnect (`inMatch`)**:
   - `inMatch` is stored in each socket attachment (survives hibernation).
   - If Host disconnects while `!inMatch` (lobby/post-match): Worker promotes surviving Guest to `host`/`p1` and sends `welcome` **before** `peer_left` + `room_state`.
   - If Host disconnects while `inMatch === true`: Worker does **not** promote; Guest receives `peer_left` and exits cleanly to lobby.
   - Client checks `msg.role === 'host'` (not `onlineRole === 'host'`) for lobby disconnect messaging.
5. **2–4P room life cycle**:
   - Joining is allowed during a match. The new player waits (`playing: false`), receives no `state` or `fx`, cannot send `input`, and takes part in the next `start`. Only a fourth live player makes the room full.
   - The running match is stored on the **host socket** (`match`), so losing the host always ends it. The remaining players reopen the room, and the first one back is the new host.
   - A guest that returns with the same `sid` gets its `pid` back. A late joiner avoids seats that a dropped player may still reclaim.
   - `dropGhosts` runs on traffic, never on a timer. It removes a socket that has a `sid` and has been silent for 30 s. Sockets without a `sid` are never timed out.
   - The host covers a guest with a bot after 4 s of silence, and hands the fighter back on the next input.
   - A hidden host tab keeps simulating through a Blob Worker clock (`syncHiddenHostClock`).
6. **Ping Pill Quality Colors (`#hudPingPill`)**:
   - `< 60ms` → emerald (`text-emerald-300`)
   - `60–129ms` → amber (`text-amber-300`)
   - `>= 130ms` → red (`text-red-400`)
