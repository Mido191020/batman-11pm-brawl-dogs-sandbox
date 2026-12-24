# Phase 05 — Suit readability on the rooftop and in the locker

## Goal and scope

Can the eight remaining suits carry recognizable details from their portraits into the match at game scale? This pass changes costume portraits and the shared cape drawing routine in `index.html`. It retains Midnight Rose as the reference and keeps all nine IDs, prices, equipment rules, controls, simulation and online messages intact.

## Five whys

1. **Why did a locker selection look different on the roof?** The two original JPEG card portraits and several simplified SVG cards used different lighting, cropping and proportions.
2. **Why did that matter in combat?** Most small fighters had the same straight pair of legs. At rest the previous leg anchors were only 9.2 world units apart and their boot shapes nearly touched.
3. **Why were similar color schemes difficult to tell apart?** Much of the identity sat in small badges. A black and gold shoulder edge or silhouette remained easier to see than the badge alone.
4. **Why did changes to the cards miss this?** The game renders the fighter with Canvas geometry independently from the portrait, including a separate hair palette. Rose used dark purple hair despite the light reference ponytail.
5. **Why could the mismatch recur?** A valid image and a working equip button did not test the same suit across an idle stance, a reversed run and an airborne pose. The new checks pair those views with isolated render probes.

## Changes and tradeoffs

- Adapted the existing mask, eye and emblem motifs to one embedded 160 × 160 SVG composition. The helper generates the eight portraits when the roster is constructed. No external downloads or per-frame SVG generation.
- Added a high collar and oval mark for 1989, a lower shoulder plate and angular badge for Vigilante, swept fins and a bright visor for Cyber, a wide stance and red wings for Crimson and contrasting shoulder armor for Arctic Stealth.
- Extended Batwoman's red hair, gave Batgirl gold boots and copper hair, and aligned Rose's light fringe and ponytail with the supplied concept sheet. The scarf remains independent from the hair.
- Replaced rotating rectangular legs with articulated thigh and shin contours. Grounded sole height depends on step lift separately from torso breathing. Static ankle separation spans 22–32 world units. The new contours add Canvas work. Frame pacing must be measured separately.
- Preserved the previous rear arm swing amplitude while normalizing the stride. Lowered the head center two world units for more room below the nameplate. No collision dimensions changed.

## Guardrails and evidence

Run `node tests/phase5.cjs` from the repository root. An optional HTML path runs the same checks against a saved baseline. The pre-change sample failed the SVG requirement on a JPEG. The new sample passed all nine unique inline SVG checks and 48 render probes (eight costumes × three velocities × two ground states). Each probe rejects non-finite drawing coordinates and fighter mutations. The stub tests geometry inputs, not actual pixels.

An independent Chrome pass decoded all nine portraits and rendered the roster at 1350 × 800 in a local harness. I compared the idle row with the reversed running row and the airborne row. The first pass exposed a sharply folded shin on airborne fighters and little space under tall nameplates. I reduced knee offset and tuck, widened the boot and lowered the head before rechecking. Reject the result if a portrait fails to decode, a stationary sole floats away from its partner, the name obscures the eyes or the left-facing hair extends in front of the face.

The visual sample covers one arena. Readability across monitors and all animation timings still needs human playtesting. This pass does not establish a frame-rate guarantee.

## Online costume check
A fighter created with peer style metadata now draws the same custom ears and emblem as the local owner on eligible suits. A recording context compares the actual drawing calls for both roles. A bot without peer metadata must produce a different trace. This catches a renderer that silently discards both players’ customizations.
