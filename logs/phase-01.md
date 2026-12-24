# Phase 1 — Midnight Rose and Batman site identity

## Five whys
1. Why did the original fighter look static? Feet shared a narrow stance and the block arms barely changed shape.
2. Why did that survive portrait updates? The locker and the Canvas character use different assets.
3. Why did the whip look detached? Its origin followed a body offset instead of the rear fist.
4. Why did the first prototype still fail during parry? The generic shield crossed the new goggles. The tilted shin also tilted a planted foot.
5. Why did a standing portrait miss both defects? The check needed active poses and mirrored silhouettes at match scale.

## Decisions
The supplied concept guided the new inline SVG, rose lenses, dark ponytail and pink lash. Cached Path2D contours use separate knee, elbow and boot transforms. The lash starts at the hand. A shorter guard arc clears the goggles. The existing shared body renderer remains available to the other eight fighters. Contact rules, prices and input bindings stay unchanged.

The old favicon already contained a bat. The lobby had no inline emblem beside its ritual label. The new gold oval and dark bat share one path across that badge, tab icon and manifest. A smaller maskable variant leaves space for the OS crop. No external assets were added.

## Verification
Run `node tests/phase0.cjs` then `node tests/phase1.cjs ../captures-01` with Chrome and Playwright available. The browser check compares all three logo paths and the actual icon URL, decodes and equips every suit, captures the lobby and each fighter, checks the three compact layouts and samples two 5-second matches. Use a fresh capture directory per branch. The report distinguishes a rolling CPU sample from whole-run frame intervals. No asset downloads are required.

The original and revised poses were compared at 1280×720 for idle, run, anticipation, active contact, air, guard, stun and opposite facing. The second pass cleared the guard and flattened the planted boot. Independent inspection caught an unsettled portrait capture. The test now scrolls the card into view before capturing. This phase does not establish stable 60 FPS or verify installed-device icon caching.
