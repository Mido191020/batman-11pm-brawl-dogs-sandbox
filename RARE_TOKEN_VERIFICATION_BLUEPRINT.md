# Rare Token Verification Blueprint — Batman 11:00 PM Rooftop Brawl

## 1. Core Falsifiable Question
Can a single zero-dependency command (`node scripts/verify_all.cjs`, running in < 5 seconds locally and in GitHub Actions) verify **100% of mechanical regressions, edge cases, protocol invariants, Safari/mobile traps, and PR diff risks** against the **actual codebase** — leaving human review exclusively for visual art taste, combat feel, and product decisions?

## 2. Primary-Source Rare Tokens & Switching Values

### Rare Token A — The Oracle Gap (`Coverage ≠ Fault Detection`)
- **Primary Source**: Inozemtseva, L., & Holmes, R. (ICSE 2014, ACM Distinguished Paper), *"Coverage Is Not Strongly Correlated with Test Suite Effectiveness"*, `https://www.cs.ubc.ca/~rtholmes/papers/icse_2014_inozemtseva.pdf` (DOI `10.1145/2568225.2568271`).
- **Mechanism**: Controlling for test suite size, statement, branch, and decision coverage all show low-to-moderate correlation with mutation-measured fault detection. A test that executes code without strong behavioral assertions produces high coverage with weak bug-catching power.
- **Switching Value**: Stop chasing >80% line coverage with shallow assertions. Switch to **behavioral VM tests** (all 11 real suites in `tests/`) + **seeded hostile fuzzing on real functions** (`tests/fuzz_real_code.cjs`).

### Rare Token B — Diff-Scoped / Targeted Mutation Testing (Why Naive Whole-Repo Mutation Fails)
- **Primary Source**: Petrović, G., Ivanković, M., Fraser, G., & Just, R. (IEEE TSE 2021, arXiv:2102.11378), *"Practical Mutation Testing at Scale: A view from Google"*, `https://homes.cs.washington.edu/~rjust/publ/practical_mutation_testing_tse_2021.pdf` and `https://arxiv.org/abs/2102.11378`.
- **Mechanism**: Across Google's ~2B LOC codebase (~40,000 daily changelists, 150M+ daily tests), traditional whole-repo mutation testing is computationally intractable and noisy (developers initially flagged **85% of raw mutants as unproductive**). Google solved this with **diff-based incremental mutation**, **arid-node suppression**, and **probabilistic operator selection**, surfacing ~2M actionable mutants with a median of **2 live mutants per changelist**.
- **Switching Value**: Never run exhaustive whole-repo mutation testing in PR CI. Run **targeted high-signal mutations on actual invariants** (`tests/mutation_real_gate.cjs` — 8 real faults in `index.html`, `worker/src/index.js`, and `sw.js`, requiring a **100% real kill rate**).

### Rare Token C — Anti-Goodhart Law for Verification Scripts
- **Failure Mode Caught**: Never re-implement "toy helper copies" of production functions inside a fuzzer or construct a 40-line fake repo string inside a mutation script. That passes `2000/2000` even if `index.html` is broken or deleted.
- **Enforced Rule**: Every layer in this bundle loads and executes the **actual** `index.html`, `worker/src/index.js`, and `sw.js` files.

## 3. Architecture of the 5 Real Layers (`node scripts/verify_all.cjs`)
1. **Layer 1 (`L1_UNIT_VM`)**: Runs all **11 zero-dependency Node VM test suites** already in `tests/` (`phase0`, `phase2`, `phase3`, `phase4`, `phase5`, `cache`, `relay`, `review_fixes`, `copy`, `effects`, `watchdog`) + auto-runs the 4 Playwright E2E suites when Playwright is installed.
2. **Layer 2 (`L2_REAL_FUZZ`)**: `tests/fuzz_real_code.cjs` — **2,200 deterministic Mulberry32 seeded hostile trials** directly against real `storyPortrait`, real `drawArena` (with strict Safari `IndexSizeError` spy), real `BrawlRoom` (`worker/src/index.js`), and real `sw.js`.
3. **Layer 3 (`L3_REAL_MUTATION`)**: `tests/mutation_real_gate.cjs` — copies the real repo to an isolated temp dir, injects **8 real faults** (`shadowBlur`, paid suit, rooftop platform, external CDN, guest-forged `match_end`, Worker timer, SW invite-query leak, unclamped Safari `deckArtCanvas` crop), and proves the real test suites kill **8/8 (100%)**.
4. **Layer 4 (`L4_PERF_STATIC`)**: `tests/perf_static_budget.cjs` — verifies hot-loop perf (`setTransform` particle batching, zero `shadowBlur`), Safari constraints (`font-weight <= 900`, `deckArtCanvas` clamp, `#clashRight` diagonal), `getSuitLayers` width `>= 48`, canonical `batStyle`/`rematch_req` schemas, and zero `response.type === 'basic'` Node cache trap.
5. **Layer 5 (`L5_PR_DIFF_RISK`)**: `scripts/auto_pr_review.cjs` — scans only added `+` lines in `git diff origin/main...HEAD` for P0 blockers and P1 warnings.

## 4. The Honest Boundary (~85% Machine vs. ~15% Human)
- **Automated (~85%)**: Syntax, offline zero-CDN, Worker hibernation/security, schema drift, SW cache isolation, Safari `IndexSizeError` bounds, hot-loop perf regressions, mutant kill-rate proof, and PR diff P0 gates.
- **Human-Only (~15%)**: Visual art aesthetics & composition, hit-stop / combat "game feel", physical iOS Safari & Android Chrome touch ergonomics, and real-world WAN latency / Cloudflare Edge deployment checks.
