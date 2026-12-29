# Bug fixes, nine suits and refactor

Branch `feat/e2e-fix-refactor-suits`, compared with `main` at `90a5537`. Line numbers are for `index.html` on this branch unless another file is named. Tests in the last column of the bug table are groups in [`tests/master_fixes.cjs`](../../tests/master_fixes.cjs) unless a file is named. Run one group with `node tests/master_fixes.cjs index.html worker/src/index.js "<start of its name>"`.

| | `main` | this branch |
|---|---|---|
| 43 scenarios in real Chromium, solo and rooms of 2 to 4 | 26 pass, 17 fail | 43 pass |
| Repository gate, without its browser suites | 20 pass, 2 fail | 23 pass, 0 fail, 58 of 58 mutants killed |
| Six browser suites | 5 exist | all 6 exit 0 |
| Functions over 60 branches | 10 | 0 |

**Not done here, and needed before players get all of it:** deploy the Worker, update the ONVO bridge file (section 5), and play on real phones. See [Handoff](../../Handoff.md).

## 1. Bugs found and fixed

"Blueprint" is the item in the fix blueprint. "New" was found during the end-to-end pass.

### Match, coins and saves

| Bug and how to see it | Source | Fix | Test |
|---|---|---|---|
| Two knock-outs in one step, or a late `match_end`, paid coins, crowns and rivalry twice | 7.1 | `finishMatch` stops when the match is over, and so does `checkMatchEnd` (4604, 4767) | `match end: a finished`, `match end: the end check` |
| A guest's end card showed 0, 0, 0, or numbers from an earlier offline match | New | Numbers start at zero in every match and guests read theirs from the host (`readOnlineTally` 5540) | `match end: online numbers`, `match end: a guest reads` |
| A deflected batarang did not count in the career record | New | Both kinds of parry use `creditParry` (4268, 6131) | `saved data: a batarang` |
| A damaged save stopped the game from starting, or gave `NaN` coins | New | `cleanProfile` checks every field (1430) | `saved data: a damaged save` (3 cases) |
| Closing the tab during a story chapter saved the chapter's rooftop as your own pick | New | A borrowed rooftop never goes into the save (1486, 1495) | `saved data: a story` |
| One swing could be reported twice for one rival | 7.4, S14 | Each swing and each batarang keeps the list of who it hit (4277, 5954) | `security: one swing` |
| The end card did not say what coins are for | 8.6 | "X coins to unlock … → Locker" button (`syncEndGoal` 4758) | `match end: the end card` |
| "Neon Parry Ring" cost 180 coins and did nothing since it was added in `d668c3d` | New | The buyer's shield is now cyan (7030, 7144) | `shop: the Neon` |

### Rooms

| Bug and how to see it | Source | Fix | Test |
|---|---|---|---|
| After a second match the host's Start button stayed dead | New | The roster is drawn again after every match (8903) | `match end: the host can start` |
| "Play again" and "Quit match" in an offline match closed your online room | New | Both keep the room (8523, 8563) | `online: a match against` |
| A host could start while a guest was in a story chapter. The guest then had story goals in an online fight | New | Story state is cleared at the start of an online match (8513, 9010) | `online: a match that starts` |
| A guest who came back to the tab saw old positions first | 6.3, S12 | Old pictures, clock and held keys are dropped on return (3570, 8970) | `online: a guest who` |
| A rematch request stayed invisible when its line was hidden | 3.6 | `setEndNote` shows the line (4751) | `match end: a rematch` |
| A dead phone got a fresh 30 s each time the room woke up | 6.2 | The last message time is stored with the socket, at most every 10 s (`worker/src/index.js` 59, 231) | `room server: a dead`, `room server: the time` |
| Effects for guests existed only inside the socket code, out of reach for the ONVO bridge | 3.1 | `handleOnlineFx(msg)` (9151) | `online: one function` |
| ONVO: "Play with friends" opened the wrong room window. Code and invite led to a 404. Full screen showed the raw address | 3.4, 8.3 | `openRoom()` in solo. Our code, invite and ping are hidden in an ONVO room. No raw address (585, 9428, 9899) | `ONVO:` (2 groups) |

### Controls and screens

| Bug and how to see it | Source | Fix | Test |
|---|---|---|---|
| Ctrl is Block, so Ctrl+D or Ctrl+S in a fight opened browser windows | New | Fight keys never reach the browser during a match (3859) | `controls: the keys` |
| Keys held with Command stayed down for ever on a Mac | New | Combinations with Command are ignored (3857) | `controls: the keys` |
| Pause had three different rules | 8.1 | One `canPause()` (3606) | `controls: one rule` |
| First-fight tips covered online fights | 8.2 | Tips wait for an offline fight (9873) | `tips:` |
| One mode had several names on different screens. The online difficulty lock was invisible | 8.4 | One `matchLabel()` (4744) and an "Online = Knight" chip | `online: every screen`, `tests/ui_screens.cjs` |
| Nothing checked for cut-off or overlapping buttons on a phone held sideways | 8.5 | New check at 844×390 and 667×375 | `tests/ui_screens.cjs` |

### Picture, sound and safety

| Bug and how to see it | Source | Fix | Test |
|---|---|---|---|
| The canvas was resized again and again in a match on slow phones, each time with a freeze | 5.1 | Rain and sparks go first, then at most one resize per match (8304) | `quality: a slow` |
| Two names printed over each other. The check read `o.hp`, which never existed | New | Names stack (7197) | `quality: name` |
| A rival's floor ring vanished on most of the roof | New | Always drawn (7092) | `quality: a rival` |
| Any player could fill memory with cape pictures by sending new trim colours | 4.2, S11B | Only `#rrggbb` passes, in page and Worker. At most 12 pictures per suit (1424, 7266, `worker/src/index.js` 23) | `security: at most`, `security: only`, `room server: only` |
| `window.__BATMAN_ENGINE__` was public | 7.2, S11B | Only on localhost or with `?debug=1` (8341) | `security: the diag` |
| A made-up ear name such as `constructor` from another player could stop the drawing | New | The lookup has no inherited names (7809) | `suits: a made-up` |
| Music stayed silent after mute, a music switch or a tab change. The fight track never played | New | `syncLocalBgm` keeps the right track running (1940) | `sound:` (3 groups) |
| The lobby hero was blurry, because stored pictures were enlarged twice | New | The hero is drawn fresh (8033) | `suits: the lobby` |

### Blueprint items that turned out differently

- **7.3** `lastBeepSec = -1` on resume would silence the next number. The countdown already survives a pause, and a test now holds that.
- **8.2** The tip box was already hidden on leaving a match. Only the online case was wrong.
- **5.1** The phone limit was already 1.25, below the suggested 1.5.
- **7.4** `pointercancel` was already handled. A test now holds that too.
- **3.2, 3.3, 3.5, 5.3, 5.4** live in the packager, which is not in this repository. See section 5.

### Test expectations that changed

`tests/phase3.cjs` now expects a slow phone to lose rain first and to resize at most once per match, because item 5.1 asked for that behaviour. Other edits to older tests only change how they cut the code out of the page, or open it with `?debug=1`.

## 2. Suits

![Nine suits on a desktop, before and after](suits-desktop.png)

![Nine suits on a 390×844 phone, before and after](suits-phone-390x844.png)

![Black outlines, before and after](suits-black-outline.png)

![Four fighters together, before and after](four-fighters.png)

### Rare tokens and switching values

| Token | Evidence | Switching value |
|---|---|---|
| **Light the edge, do not thicken it.** A rim highlight separates a dark figure from a dark city better than an outline | [Verified Primary] [Valve, NPAR 2007](https://www.cs.princeton.edu/courses/archive/fall07/cos597B/papers/mitchell-team-fortress.pdf): "Silhouettes are emphasized with rim highlights rather than dark outlines". Contrast measured in this game | At 1.3 units wide: 52% opacity gives 1.59:1 against the city and is lost, 85% gives 3.65:1. Twice the width at 52% gives only 1.96:1. **Keep opacity at 80% or more** |
| **The outline must differ, not the colour** | [Verified Primary] Same paper, Fig. 2: silhouettes are "readily identifiable" with no internal detail | Two suits that share **more than about 85%** of their outline read as one fighter. `main` reached 92%. The limit of 85% is our own choice from looking at the sheets |
| **The chest carries the contrast** | [Verified Primary] [Valve, GDC 2008](https://cdn.fastly.steamstatic.com/apps/valve/2008/GDC2008_StylizationWithAPurpose_TF2.pdf): "Highest contrast at chest level, where weapon is held" | One fighter unit is 0.84 px on a 390 px phone. A detail **under 1.2 units** is smaller than a pixel, so emblems are flat, large shapes |
| **Stored pictures have a size limit** | [Verified Primary] [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) advises against scaling in `drawImage` and against `shadowBlur`. Blur checked in the lobby | Pictures stored at 3× are sharp **up to 3 px per unit**. The lobby needs 6.4, so its hero is drawn fresh |

[Unverified Hypothesis] *Mark of the Ninja* uses the same rim-light idea. No primary source was found, so nothing here depends on it.

### Nine suits

Each was compared with its portrait in `assets/suits/<id>.jpg`.

| Suit | Outline | Emblem | Cape or prop | Gauntlet and belt | Surge colour |
|---|---|---|---|---|---|
| `vigilante` | Tall blade ears | Gold bat | Cape from the neck, three scallops | Three fins, gold belt | Pale gold |
| `cyber` | Fins swept back, shoulder plates | Hexagon core | Cloak split into two stiff tails | Plated guard, blue belt | Ice blue |
| `crimson` | Slimmest body, tallest ears, full mask | Large red bat | Stiff red glider wing | One long blade, dark red belt | Light red |
| `dark89` | Cowl and cape in one bell shape | Bat in a yellow oval | Cape closes around both sides | Bronze fins, gold belt | Pale gold |
| `stealth` | Upright ears, high collar, square plates | Dark bat on a light chest | Heavy cloak cut straight | Square guards, dark belt | Pale ice |
| `batwoman` | Long red hair | Sharp red bat | Swallow-tail cape, red lining | Small red guards, red belt | Light red |
| `catwoman` | Tall cat ears, collar | None. Goggles and green eyes instead | Whip | Long gloves, pink belt | Pale gold |
| `batgirl` | Short flicked hair | Gold bat on violet | Short wide cape, gold lining | Small gold guards, gold belt | Violet |
| `rose_shadow` | Pearl ponytail, no cowl | None. Black corset instead | Silk scarf with two ends | Small pink guards, pink belt | Pink |

**What guards the suits**

| Rule | Result | Test |
|---|---|---|
| Two outlines share at most 85% | Worst pair 80.6% idle, 81.0% running, 81.9% striking. On `main` 89.6%, 90.0% and 92.3% | `tests/suit_silhouettes.cjs` |
| Drawn exactly as large as the hit box | 1:1 for all nine, at two sizes | `suits: they are drawn` |
| No gradient, `Path2D` or canvas is created while a fight is drawn | 0 in 200 frames of nine suits in ten poses | `suits: a fight creates` |
| Few shapes per fighter | At most 24. Catwoman had 52 | `suits: a fighter is` |

On phones the camera is closer (`width / 580`, item 4.3), so fighters and hit boxes grow together by 7%.

## 3. Refactor

`index.html` is still one file without a build step. Named sections and a reading order stand at the top of the script. Each large function is now a short list of named steps.

| Function | Lines before | Lines now |
|---|---|---|
| `update` | 553 | 77 |
| `syncOnlineGuest` | 350 | 40 |
| `drawCapeFighter` | 345 | 41 |
| `draw` | 287 | 39 |
| `drawFighter` | 278 | 66 |
| `updateAI` | 203 | 30 |
| `ws.onmessage` | 134 | 7 |

| Whole script | Before | Now |
|---|---|---|
| Functions | 175 | 294 |
| Over 80 lines | 22 | 7 |
| Over 60 branches | 10 | 0 |
| Script lines, with all fixes and new suits | 9,000 | 8,917 |

- **Shared rules:** the host and the guest's prediction now use the same running, gravity and roof code, so they cannot drift apart.
- **Removed:** raised platforms, drop-through and vents (every roof is flat), a rain tile with undeclared variables, a call to a function that does not exist, `hitFlash`, `localBgm` and unused styles.
- **Proof that play did not change:** 22 seeded matches (solo, story, 1 vs All, rooms of 2 to 4, lost connections) gave the same state, drawing calls and page at 178,781 checkpoints before and after the refactor.

### Frame time

Software drawing on a computer, four fighters, all nine suits in turn. `main` was measured twice in each round to show the noise. These are not phone frame rates.

| | `main` | This branch | Change | Noise |
|---|---|---|---|---|
| Desktop, four fighters | 1.97 ms | 1.98 ms | +0.5% | 1.3% |
| Desktop, whole frame | 6.90 ms | 6.88 ms | −0.1% | 0.3% |
| Phone size, four fighters | 0.67 ms | 0.68 ms | +2.9% | 2.6% |
| Phone size, whole frame | 2.17 ms | 2.37 ms | +7.3% | 3.5% |

The phone's whole frame costs more because the closer camera draws larger fighters. The limit was +10%. The new suits first missed it on phones, at +18% for four fighters. An earlier check had not shown this, because most of its fighters stood outside the picture. `ab59a4e` fixed it.

## 4. Verification

| Command | Result |
|---|---|
| `node scripts/verify_all.cjs --no-browser` | exit 0. 23 passed, 0 failed, 1 skipped (the browser suites, run separately below). 58/58 mutants, P0=0, P1=0 |
| `node tests/phase5.cjs`, `ui_shell.cjs`, `online_rooms.cjs` | exit 0 each |
| `node tests/gameplay.cjs`, `phase1.cjs`, `phase6.cjs`, `phase7.cjs`, `ui_screens.cjs`, `suit_silhouettes.cjs` | exit 0 each, with Playwright's Chromium in place of Chrome |
| S11B probe: 50 colours for one suit | 12 pictures kept |
| ONVO anchors | Each of the three is found exactly once |
| `shadowBlur`, outside scripts, fonts or images | None |

## 5. For the ONVO bridge file

The page is ready for these. The calls belong in `onvo_bridge_snippet.js`, outside this repository.

- **3.1** On a `fx` event call `handleOnlineFx(msg)`. It checks role and state itself.
- **3.2** After `guestSnapDirty = true` call `noteGuestSnapshot(msg, lastGuestSnapAt)`.
- **3.3** On `input` call `takeGuestInput(msg)`. It keeps the host's silence check up to date.
- **3.5** Send each player's `suit` and `batStyle` when they connect and when they change.
- **3.6** On `match_end`, `rematch_req` and `emote` call `ROOM_EVENTS[msg.kind](msg)`.
- Set `__isOnvoBridge = true` on the bridge's socket. The page then hides our own code, invite and ping.

**Before publishing:** `assets/audio/dk1.mp3`, `dk2.mp3` and `gotham_intro.mp3` have no source or licence noted, unlike the `_cc0` files. Please check the rights.
