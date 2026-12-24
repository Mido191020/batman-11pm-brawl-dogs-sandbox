## Summary
- What changed and why (1-3 bullets).

## Hard Invariants Checklist
- [ ] Zero-CDN single-file `index.html` preserved (`0` external URLs, zero `ctx.shadowBlur`)
- [ ] Flat rooftops (`platforms: []`, `vents: []`) preserved
- [ ] All 9 suits remain free/unlocked (`cost: 0, crownsReq: 0`)
- [ ] Zero timers in `worker/src/index.js`, canonical `batStyle` (`ears`/`emblem`/`trim`) & `"rematch_req"`
- [ ] No direct push or merge to `main`

## Verification
- [ ] `node scripts/verify_all.cjs` passed (all 5 layers: 11 Node VM suites + 2,200 real fuzz trials + 100% real mutant kill rate + perf/Safari guardrails + P0=0 PR diff review)
- [ ] Checked mobile (`<= 520px`), jump feel, and Safari `drawImage` / `clip-path` rendering
- [ ] Updated `logs/phase-09.md` with commits, benchmarks, and remaining handoff notes
