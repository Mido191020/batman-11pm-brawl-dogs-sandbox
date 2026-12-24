# Phase 04 — Combat readability

## Question and boundaries

Can a player distinguish anticipation, contact, follow-through and recoil on both screens without changing the collision tick? The simulation owns hit detection. This phase changes rendering and snapshot metadata only. Damage, reach, input buffering, attack cooldown, knockback, hitstop duration and Worker behavior stay unchanged.

## Five whys

1. Why did a jab sometimes look like a cross? Two effects drew over the arm, and one read the next combo step.
2. Why did the step change mid-punch? The damage handler advances the combo immediately on contact.
3. Why did the guest see a different effect? The old snapshot included an attack flag but omitted the class captured by startAttack.
4. Why could recovery restart late? On a rising edge the guest assumed that all 160 ms remained, including when the first packet arrived mid-strike.
5. Why did this survive earlier checks? Connectivity, acknowledgment and frame counters could all pass without comparing an actual snapshot to a frozen pose on the guest.

## Changes and evidence

- **Verified in source.** The hit-test branch starts one fixed step after the timer becomes 160 ms. The rendering envelope holds full extension through the first 40 ms and uses a smoothstep return over the last 120 ms. This aligns the first possible collision with extension. A target entering reach later can still be hit during recovery.
- **Verified in source.** The shared body transform starts above the ground ring. Windup leans back, a live punch leans forward, and recoil eases out over the last 140 ms of stun. The reflection restores the previous alpha so grounded invulnerability flicker survives. The existing dash, jump and damage logic is untouched.
- **Verified in source.** Both rigs use the same extension curve. The cape rig bends the leading arm and retains a guard hand. Midnight Rose uses class-specific wrist height and reach. A single fading sweep replaces overlapping arcs. The colors and directions distinguish the base jab, cyan cross and red finisher. Air and dash attacks use the finisher class.
- **Verified by the packet test.** Fighter row 10 preserves bits 0–11. Bits 12–13 carry the frozen visual class (0, 1, 2). Bits 14–21 carry the nearest remaining millisecond, with a minimum of 1 while active. Idle adds zero. The guest caps active time at 160 ms and windup at 240 ms, corrects on fresh snapshots only, and otherwise uses the existing local decay. The 14-column row stays intact. A legacy host supplies zero upper bits, so the guest keeps its rising-edge timers and renders a jab. Old guests can still read the original flags. No relay transformation is required.

## Reproduction and release checks

Run `node tests/phase4.cjs` from the repository root. The isolated pre-change run failed on a missing swingClass helper. The patched run passed. Node executes the actual snapshot sender and animation helpers in a local VM. Cases include a deliberately advanced combo, all three classes, a sub-millisecond remaining timer, dash and air windups, a legacy packet, grounded flags, contact through one fixed step and monotonic return to guard. Reject a timing error greater than 1 ms or a changed lower flag bit.

For visual inspection, capture frame strips for both rigs facing in each direction. Include a windup, the first attack tick, a cross immediately after combo advancement, a finisher, recovery, parry and a hit. Reject an arc obscuring a fighter's eyes, a disconnected wrist, or a rotating ground marker. Compare a mirror match at normal scale and inspect the actual browser console.

## Limits and rollback

The VM check verifies serialization and pose math. It does not prove smooth rendering, real network timing or subjective readability. Missing an entire attack between snapshots can still hide it. Packet correction follows host sample time without estimating one-way transit. Revert this phase's renderer, snapshot metadata and matching tests together if the integrated browser checks fail. No data migration is needed.

## Integrated checks
The raw interval ring now ignores hidden frames and the first frame on return. A controlled 170 ms foreground stall immediately afterwards must still register. This prevents tab suspension from distorting measurements without hiding actual stalls. The previous four-fighter Chrome sample had a 33.3 ms p95, above the 20 ms target. The pull request workflow runs syntax and deterministic checks with read-only repository access. Browser probes remain local.
