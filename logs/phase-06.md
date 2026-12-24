# Phase 06 — Online recovery and jump parity

## Objective

Can the guest release a jump, recover directional control within one second of a 400 ms transport stall, and start the next round with no inherited input? The authority stays on the host. Combat reach and scoring rules stay unchanged.

## Five whys

1. **Why can a guest short hop turn into a full jump?** The guest could halve upward velocity locally while the host continued the original jump.
2. **Why did the host continue?** The guest transmitted the press but no corresponding jump release.
3. **Why did correction feel inconsistent?** Prediction used −590 instead of −650 and omitted the second jump, reduced apex gravity and accelerated fall. Old grounded snapshots could also pull the fighter down while the jump was in transit.
4. **Why could state persist across rounds?** The original match-start path reset sequence counters but left the held directions and action buffers in the connection lifecycle.
5. **Why did existing checks miss this?** A progressing acknowledgement counter proves receipt. It does not prove that a release edge existed, a pose stayed frozen or the next round started neutral.

## Changes and guardrails

- Send one optional `cut` edge on release. Consume a buffered release after the jump, including press and release within one simulation tick. Keep the existing velocity cutoff below −210 and half-speed rule. The original local release behavior remains immediate when no jump is buffered.
- Match host jump speed, horizontal acceleration target and velocity cap. Use 0.78 gravity near the apex under 95 absolute vertical speed, 1.36 on descent and 1.85 on fast fall. Append remaining jumps at fighter row index 14. Older snapshots can omit this field. No new bit assignments.
- Protect the predicted jump from pre-ack vertical blending. Keep the host authoritative during stun or dash, even after local presentation timers expire. Continue guest transmission during hitstop and defer pose integration until the freeze ends.
- Clear the action buffers, direction keys, input signature, sequence history and send clocks at start and close. Ignore obsolete socket callbacks, non-playing host input and repeated numbered inputs.
- The relay accepts match end and effects only from the host. For full release behavior, both browsers need the updated client. The existing 32-entry history is bounded. This is partial prediction, with no full input replay or rollback.

## Independent verification

Run `node tests/phase6.cjs` from the repository root with Chrome installed and Playwright available through Node module resolution or `NODE_PATH`. Run `node tests/phase2.cjs` for human input parity.

The fixture opens two Chrome processes. Playwright intercepts navigation and WebSocket traffic locally. The actual Worker BrawlRoom message and disconnect methods run against simulated attachment storage. The harness substitutes the upgrade handshake and forces an end using the game's finishMatch function. It then exercises the guest request and host rematch controls. The host leaves during the new match. The guest must return to the lobby without promotion or a browser exception.

**Verified locally.** Before the patch the original client failed to deliver a jump release within three seconds. On the phase 2 client with this patch, phase 2 parity and the phase 6 test passed. One initial run under load exceeded the 15-second startup wait. Setup now allows 30 seconds and fails immediately on page errors. The post-stall recovery limit remains strictly under 1,000 ms.

| Injected delay each direction | Stall | Recovery after release | Highest sequence | States delivered during scenario |
|---|---|---|---|---|
| 80 ms | 400 ms | 282 ms | 6 | 15 |
| 150 ms | 400 ms | 206 ms | 10 | 13 |

Recovery requires a new input, a guest acknowledgement covering the latest delivered input, at least three new states and a released left key on the host. The stall queues traffic in order. Buffered messages can arrive together, so these figures are individual observations and do not estimate network round-trip time. The test also checks one release, landing, neutral rematch state and mid-match host departure.

**Limits.** No production traffic, real packet loss, Cloudflare hibernation cycle, WAN latency measurement or cross-device hardware validation. A separate visual check is still needed to quantify perceived correction distance. The client, relay and cache changes can be reverted together. Open tabs need a reload.

## Integrated verification
The current sender emits 15 fields. Phase 4 checks the original swing bits plus the jump count at index 14. The receiver only reads an integer count, leaving prediction intact for older rows. The host sends a parry effect on projectile deflection. Late guest effects retain audio, particles and shake without starting another simulation freeze.

Both blur and a hidden tab clear buffered actions and transmit neutral directions through the existing sequenced input path before the next frame. In a first combined test, extra left presses preceded a jump timeout. The cause was not isolated. The focus probe now holds down after landing so it cannot walk the fighter off the roof. It checks both the immediate outgoing signature and the actual host state. The integrated two-process repeat passed with 135 ms and 199 ms recovery after a 400 ms stall at 80 ms and 150 ms one-way simulated delay. Jump release, rematch and disconnection passed.

Run node tests/relay.cjs for duplicate close notifications, role permissions, survivor flags and lobby promotion. Run node tests/cache.cjs for network-first navigation with a shared offline fallback, stale cache deletion, quota errors and cache isolation. Both passed locally. These tests simulate the platform APIs. No Worker or site was deployed.
