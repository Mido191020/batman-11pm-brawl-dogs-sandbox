# Phase 03 — PC frame pacing and adaptive resolution

## Scope and acceptance

Keep the 60 Hz fixed simulation, existing combat, arena art and external asset count unchanged. A quality change must leave a rendered frame on the canvas. An unchanged viewport must cause zero backing-store writes. A 500 ms interval must appear in diagnostics even when it falls outside the 95th percentile.

## Five whys

1. **Why could an adaptation produce an empty frame?** The previous loop called resizeCanvas after drawing. Assigning a canvas dimension clears its bitmap.
2. **Why could that happen on an ordinary 1x screen?** The previous step changed the cap from 1.5 to 1.15 without checking effective DPR. Both clamp to 1 on this screen.
3. **Why was the resize expensive?** The same callback regenerated two 1240 × 560 parallax layers. Their seeded artwork depends on arena ID alone.
4. **Why could the reported work time miss this?** The previous callback read its elapsed time before resizing. It also dropped intervals over 120 ms from the raw timing ring.
5. **Why did this escape the earlier checks?** A rolling work percentile cannot detect a clear after the final draw or guarantee that an isolated stall was recorded. Exercise the callback in order and record long intervals explicitly.

## Implementation and guardrails

- In index.html, adaptResolution now runs before draw. Its cost belongs to the same work sample. A slow window means raw P95 above 22 ms or work P95 above 18 ms. Keep the 2 s pressure budget and the additional 0.5 s delay after stepping down under continuous pressure.
- Choose the next lower tier from the rendered DPR. A 1x display skips ineffective caps and reaches 0.85 under sustained pressure. Do not reduce below 0.85 on a display capable of that density. Lower particle and rain counts remain active during pressure.
- Recover one effective level after 8 continuous seconds below 18 ms raw and 12 ms work. Stop at the original 1.5 desktop or 1.25 touch cap. These are proposed tuning values. Measure recovery on the target display before treating them as optimal.
- resizeCanvas skips identical sizes and writes only changed backing dimensions. Reuse the last skyline pair until the arena ID changes. Gradients still respond to persona changes. Revisit that key if skyline generation gains new inputs.
- The rolling raw timing ring includes every positive callback interval. The page-lifetime longFrameCount counts intervals strictly over 120 ms and longestFrameMs retains the maximum. Read both through window.__BATMAN_ENGINE__.getState(). Background tab suspension may appear here. Take snapshots at both ends and isolate foreground tests. The fixed simulation still clamps catch-up to 100 ms.

## Verification

Run from the repository root with Node 24 or compatible Node.

    node tests/phase3.cjs

The test extracts the actual loop and resize functions into a Node VM with a deterministic clock and instrumented canvas. An optional path argument lets the same test run against a prior index.html. The pre-change copy failed on two writes for an identical resize. The changed copy passed duplicate resize, arena switch, CPU-only pressure, 33 ms cadence, delayed recovery, 500 ms stall and repeated 121 ms intervals. It also retained the frame across each scaling decision. Inline scripts passed JavaScript parsing.

This is direct evidence for the callback ordering and thresholds. It does not establish GPU throughput. For a release check use three 30 s foreground Chrome runs on a 60 Hz display, compare external frame intervals with engine samples and separately collect direct and embedded runs. Target P95 at most 20 ms and under 1% exceeding 33.3 ms. Record all stalls above 120 ms. Do not infer a rendering speedup from these unit checks.
## Integrated verification
The Chrome harness now records granted Canvas context attributes. On desktop Chrome granted alpha false and desynchronized true. All nine selections and the six mobile screens passed. A loaded five-second desktop run recorded 4.5 ms work p95, 33.3 ms whole-run interval p95 and 1398.9 ms maximum. Mobile under 4× CPU recorded 14.1 ms work p95 and 83.3 ms interval p95. The hardware target remains unverified. Reuse and invalidation are covered by the deterministic test.
