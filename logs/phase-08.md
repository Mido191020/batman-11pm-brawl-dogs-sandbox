# Phase 08 — Suit art, stages and multiplayer presentation

## Decision and scope

Branch `codex/08-art-suits-story` starts at `2c30476` on `codex/07-mobile`. All line numbers below refer to the Phase 08 handoff tree, one-based. The Worker is unchanged. Live online capacity remains two. The extra cards tested here were local DOM fixtures. Preserve offline `index.html`, the inline SVG namespace exception, no canvas shadow blur, nine free suits, empty platforms and vents, existing controls and the 3× suit cache.

## Changes and boundaries

| Commit | Files and entry points |
| --- | --- |
| `db7f937` | `index.html` — `capePortrait`, `SVG_PORTRAIT`, `drawMidnightRose`, `inkFacet`, `paintArmor`, `paintCowl`, `paintTorso`, `paintHead`, `guardProfiles`, `drawCapeFighter`. Five new armor and mask silhouettes, four contrast passes. `getSuitLayers` still serves torso and head. `storySkylines`, `storyPortrait`, `renderStoryModal`, `launchStoryChapter`, `#storyModal`, `#storyClashOverlay`, `.mode-card`, `#btnStoryOpen` and `#btnOnlineOpen` add chapter states, portraits, clash and lobby styling. Existing 1 vs All retained. |
| `4c64f85` | `index.html` — `paintLandmarks` with local `glow` and `pinnacle`, `buildDeckArt`, `buildParallaxLayers`, `deckArtCanvas`, `drawArena`. Clock, neon towers, lightning rods, deck crop and flash. `rebuildArenaVisuals` cache comment updated. `particlePool`, `spawnBurst`, `tryDash`, `tryBotDash`, `applyHit`, `update`, `impactStar`, `counterStar`, `speedSlash`, `dustPuff`, `drawImpactStar` and `draw` reuse pooled effects for impacts, KO beams, dust and speed trails. Mobile `#btnOnlineOpen .lobby-chip-label` stays on one line. |
| `4c64f85..HEAD` — Keep slow sparks visible and fit four fighter cards on narrow screens | `index.html` — `paintLandmarks` L3129–3139 and L3207–3223 paint beacon rails and stone arches on the existing mid canvas. `draw` L7221–7229 applies a size floor to triangle length and width, preserving direction, fast streaks and lifetime fade. CSS L856–903 styles `#endOverlay`, `#endCostumeImg`, `#endBadge`, `#endWinnerName`, `#endTitleLine`, `#endRewardBanner`, `#hudTop`, `#hudFighters` and `#onlineRoster`. Added `logs/phase-08.md`. Resolve this commit after checkout with `git log -1 --diff-filter=A --format=%H -- logs/phase-08.md`. |

## Evidence and open edge cases

- Before this pass, zero velocity put all three spark vertices at one point. The minimum now measures 1.5 × size along the axis and 0.42 × size on each side. A stationary spark extends downward. No object allocation in the triangle calculation.
- Unfixed in `worker/src/index.js` L104, messages over 4096 characters are silently discarded. Measure the largest four-fighter state before changing this limit. L132–144 checks host role but allows solo start. L60–75 can include disconnected attachments that L24 excludes. L198–201 clears survivor match flags on any departure.
- Unfixed in `index.html` L4499–4508, stage-two sudden death sets only the first two sorted fighters to 160 damage. Decide which tied leaders advance and what happens to the others. L7688 and L7697 label every guest P2 and require exactly two for readiness. L7879–7897 assumes a departing peer is the only opponent. These are limits for future 3–4P support.

## Multiplayer 2→4 Player & Online Handoff Spec

Implement as a coordinated client and relay change. Keep one authoritative host. Treat role as authority and pid as identity. Never use a guest-supplied pid to route controls.

### Worker — `worker/src/index.js`, class `BrawlRoom`

1. `fetch` L16–59, specifically L24–39. Replace `existing.length >= 2` with a four-live-seat limit. Reject late joins to an active match. Allocate the lowest free pid from p1 through p4, including gaps. Return it in welcome and store it in the attachment. Preserve one host and the full-room refusal.
2. `getRoomPlayers` L60–75, `broadcast` and `broadcastRoomState` L77–94 and `findByRole` L95–101. Filter disconnected sockets consistently and sort by pid. Use a single role lookup only for the host. Include pid, role, name, suit and style in every roster.
3. `webSocketMessage` L103–185. Validate joined seats at L114–144. Only the host starts with 2–4 live, joined players. Freeze and distribute the same ordered roster, arena and seed to every participant. At L146–155 stamp input with the sender attachment pid and forward to the host. At L157–166 fan each host state out to all live guests. At L175–184 keep FX and match end host-only and attribute rematch votes to unique pids. Test serialized size against L104.
4. `handleDisconnect` L187–223 and close/error callbacks L225–231. Include departed pid and role in peer_left. Clear only that seat on guest loss, keep survivors in match and reserve the bot seat until round end. On lobby host loss promote one deterministic survivor and refresh welcome plus roster for everyone. On active host loss end the session consistently. Handle duplicate close/error callbacks once.

### Client — `index.html`

1. State L1442–1461, `closeOnlineRoom` L7650–7675, `resetOnlineRound` L7704–7719 and `connectOnlineRoom` welcome/room state L7801–7810. Save selfPid from welcome. Replace the host's scalar remoteKeys, remoteBuffer, lastGuestAckSeq and onlineGuestDisconnected with per-pid control records. Clear per-round inputs and sequences at rematch, clear identity on leave, retain identity during round reset.
2. `renderOnlineRoster` L7676–7702, start listener L7960–7964, readiness L7809 and rematch handlers L7480–7490 and L7873–7876. Label seats by pid and use the same 2–4 readiness rule as the Worker. Update fixed 1v1 labels L1156–1158, L1399, L1429 and L7750. Count rematch consent once per live pid.
3. `startOnlineMatch` L7729–7769 calls `startMatch(2)` at L7741 then replaces its fighters with a hardcoded pair. Build one `createFighter` per frozen seat with stable id, costume, style, two stocks, spaced spawn and inward facing. Set isPlayer only for selfPid. Preserve `updateHudPills(true)` L7768. Bind `#hudFighters` L936 via `buildHudNodes` L5613 and `updateHudPills` L5677 in stable order. Preserve local surge, stocks, damage and dead styles. `#onlineRoster` is L1427.
4. `connectOnlineRoom` input L7813–7825. Compare sequence only against that pid's ack, then apply held keys and action edges to its buffer. In `update` L5093 tick every remote buffer at L5189. Replace isOnlineP2 at L5254–5255, L5270 and L5441/L5447 with connected-seat lookup. Drive only departed seats by AI. Keep host snapshot and guest sync dispatch L5586–5589.
5. `sendOnlineHostSnapshot` L5011–5024 already maps fighters[]. Preserve row[0] as pid and the existing cadence/backpressure guards. Replace scalar ack L5019 with ackByPid. Receive at L7826–7839. In `syncOnlineGuest` L4738 keep one 32-entry local guestInputHistory per guest browser L4765–4766. Prune using only ackByPid[selfPid] L4780–4782. Match rows by id L4798–4800 and predict only the local fighter.
6. `finishMatch` L4353 and `checkMatchEnd` L4485. Keep host adjudication and send winner pid. Resolve it on every guest L7876–7878. In peer_left and onclose L7879–7908 distinguish peer loss from host loss and local socket closure. Preserve `hostWentSilent` L7720 for authority loss.

## Repeatable guardrails

Passed on this tree from the repository root

```sh
node tests/phase0.cjs && node tests/phase3.cjs && node tests/phase5.cjs && node tests/review_fixes.cjs
git diff --check
```

Local headless Chrome used the real render functions with temporary in-memory fixtures. Checked 2, 3 and 4 cards in both containers at 1280×720, 360×780 and 390×844. No horizontal overflow in the measured rows. Four HUD cards occupied one desktop row and two phone rows. Inspected the mobile winner panel and the two new rails. These tests do not establish live 4P support or sustained frame rate.

## Remaining verification and rollback

- [ ] In foreground Chrome at 1280×720 capture actual gameplay on gotham_tower, neon_helipad and storm_spire. Include camera travel, narrowed roof, lightning rim, dash, parry, slow sparks and KO. Verify no new collision surfaces.
- [ ] Capture #storyModal with cleared, active and locked chapters, #storyClashOverlay during the faceoff, and #endOverlay after both a win and loss. Check long names, reward, stats, share and rematch controls.
- [ ] Repeat the arena and overlay captures at 360×780 and 390×844. Check touch controls, safe areas and no horizontal clipping. For 2/3/4 seats verify #onlineRoster and #hudTop with long names, ping, stocks, damage and surge. Record viewport, arena, seat count and commit in screenshot filenames.
- [ ] Benchmark separately in one visible Chrome window, no second client, hidden tabs, recording or CPU throttling. Warm up for 5 seconds, count requestAnimationFrame callbacks for 30 seconds of active fighting per arena, compute 1000 × frame intervals / elapsed ms. Save viewport, device, refresh rate, Chrome version and window.__BATMAN_ENGINE__.getState() L7383 metrics p50Ms, p95Ms, rawP95Ms, avgFrameMs, longestFrameMs, longFrameCount and dprCap. Compare with Phase 07's 60.1 FPS at 60 Hz. Report stalls separately. No FPS result claimed here.
- [ ] After the protocol changes, run the four checks above and the relay tests. Exercise 2/3/4 live seats, fifth-seat refusal, sole-host start rejection, identical input sequence numbers from different guests, guest loss, host loss, promotion, full-size snapshots, ties and rematches. Verify no crossed controls or stale acknowledgements.

For rollback of this pass only, restore the CSS, paintLandmarks and draw hunks from 4c64f85 on a review branch. Preserve the earlier art and this handoff.
