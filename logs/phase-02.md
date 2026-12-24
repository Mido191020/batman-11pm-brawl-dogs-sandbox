# Phase 02 — Human combat parity on the host

## Scope and acceptance

Given the same accepted digital input, suit and state, do host and connected guest receive identical motion, attack and dash data before the fixed-step contact check? Require exact equality. AI retains its 240 ms windup. This measures authority logic separately from packet delay, prediction and presentation.

## Five whys

1. Why could P2 be punished earlier? Their grounded punch exposed a 240 ms windup while P1 got 72 ms. The baseline regression also showed the two attacks facing opposite directions in identical states.
2. Why was P2 waiting 240 ms? The host selected bot timing for any fighter whose local player flag was false.
3. Why was that flag false? The host needs exactly one local controller for the camera, inputs and rewards, and the guest is remote.
4. Why did that affect other moves? Separate movement loops let P2 call the bot dash helper. Both neutral aim helpers consulted only local keys. Double tapping mutated only local state.
5. Why did the issue survive previous checks? A successful relay and a rising acknowledgement counter did not establish equality of the resulting actions. This phase adds a role-swap regression at the action boundary.

## Changes and boundaries

- Resolve each live fighter to local keys, connected remote keys or AI on the authority. Share movement, directional influence, drop, fast fall, mantle and action priority. Keep local presentation ownership. Both online directions are digital because the current wire format carries held booleans. Offline analog weighting remains enabled.
- Supply the human dash with its actual fighter. Both slots get 145 ms of dash, 680 ms of cooldown, at least 150 ms of invulnerability and signed impulse 540. Bot dash remains 140 ms, 1050 ms, 130 ms and 480.
- Pass the acting fighter's own controls into punch and projectile aim. Human ground, air and dash windups are 72, 65 and 55 ms. Neutral assist requires horizontal separation below 110 for punch or 360 for a throw. A punch also requires vertical separation below 64. Any held direction blocks assist. AI omits controls.
- Route online same-direction double taps below 260 ms into the existing dash queue. Keep offline immediate dash. Align online buffers at 130 ms, tick both after hitstop and clear accepted actions on success. Offline buffering remains 120 ms. Preserve Guest network processing during hitstop.
- No relay, message schema, hitbox, suit stats or reward changes. Jump release transmission, transport delays, simultaneous-hit ordering and prediction remain separate checks.

## Verification

Run `node tests/phase2.cjs` from the checkout with Node. The test extracts the real input block and action functions. It substitutes audio, effects and a deterministic AI entry, and holds the other player's direction independently. It compares mirrored ground, air, dash, stun, blocked attack, jump, parry, projectile and simultaneous dash/punch inputs. It checks exact aim boundaries, disconnected P2 and ordinary AI, residual invulnerability, 7 vs 8 fixed ticks and 259 vs 260 ms taps.

Verified primary evidence in the isolated phase checkout. The test failed on the previous input block at 0.24 vs 0.072 seconds and facing +1 vs −1, then passed on the revised block. The extracted inline script also passed Node syntax checking. No measured latency improvement is claimed by these deterministic tests. Two-browser delay and reconnection checks belong to phase 06.

Rollback by reverting this phase's commit before later input changes, or reapplying the earlier dispatch and helper signatures together if later phases have already landed.
## Integrated verification
The 25 Chrome captures and both 5-second samples passed the layout and runtime assertions. PC whole-run p95 was 34.8 ms, above the 20 ms target. The first two-process delivery probe timed out at the higher delay under load. The repeat recovered 259 ms and 757 ms after a 400 ms stall at 80 and 150 ms one-way respectively. The phase 6 harness exercises this condition again with rematch and focus checks. These samples do not establish a WAN latency bound.
