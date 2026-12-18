## Lane temple: receipt

- **Lane:** temple: how the prologue looks, playable at `?level=temple`
- **Base:** `524bfaa` (lab, final). **Head:** `c0124bf`. Draft PR into `game/test-lab`.
- **Status:** gates ran. The last delta read's fixes were not read again (see "Ranges no first-order pass read").

### What is in it
- **Stage:** `src/view/stages/temple/` holds `index.js`, `layout.js` (pure), `place.js`, `fire.js`, `storm.js`, `shots.js`, `camera.js` and `mood.js`.
- **Blender:** `tools/temple.py` builds `public/temple.glb`: 943 KB packed, 34.8k triangles.
- **Bodies and effects:**
  - `src/view/foes.js`: the shade and the Shadow.
  - `src/view/hero.js`: jump, fall and held poses, the burning sword and the broken one.
  - `src/view/effects.js`: marks, including the sweep's low wave, fire arcs, crumbs and the splash.
  - `tools/characters.py` adds the KayKit Jump clips, from the same CC0 pack. `public/hero.glb` is rebuilt.
- **Wiring:**
  - `src/main.js` reads `?level=`. The temple does not set the meadow's first-visit flag, and the temple's 'tired' event announces the Shadow.
  - One line in `src/view/view.js` calls `stage.shot`.
- **Tests:**
  - `test/temple-look.test.js` has 3 tests: the stones carry the feet where the level does, the asset budget, and one cue per lightning flash.
  - `check.py` gains the parts `temple` (keys) and `temple_touch`.

### Pacing (tuning.js, accepted by the driver)

| Value | Before | After |
|---|---|---|
| `shade.hp` | 160 | 250 |
| `shadow.wake` | 180 | 360 |
| `shadow.tired` | 180 | 210 |
| `temple.fight.second` | 50 | 80 |
| `temple.fight.gate` | 40 | 60 |
| `temple.fires` | 72 | 300 |

`npm run fights -- --levels --seeds 20` gave these totals:
- clumsy bot: 99.1 s (range 94.8 to 107.1)
- careful bot: 101.0 s
- masher: 99.1 s
- dasher: 94.2 s

Bounds that had to move with these values:
- `test/sim-temple.test.js`: terrace window from [6, 15] to [12, 25].
- `test/lab.test.js`: temple recording cap from 5700 to 7800 calls.

### Code Review gate
- **First-order review on `89f3782`:**
  - Three native reviewers: inside the diff, outside it, quality.
  - Codex `gpt-6.2-sol` high, read-only: DONE.
- **Confirmed and fixed:**
  - The court gate slab stood at the origin.
  - The landing before the hole crumbled in the sim but was still drawn.
  - The terrace paving ended short of the door court.
  - Rocks stood in the terrace's walk lane.
  - Shots turned the picture away from the way the player steered. They now give way to `rig.yaw`.
  - The lightning bolt was culled.
  - An array was allocated every frame.
  - The temple set the meadow's visited flag.
  - The 'tired' event announced the Warden.
  - `effects.js` imported the temple level.
  - Phone triangles were at 445k and are now about 300k.
- **Fix-delta 1 (`6dc65c3`), native + Codex DONE:**
  - The smoke wall never uploaded.
  - A retry did not reset the shot.
  - Shots gave way too slowly and could lose the hero.
  - All three are fixed.
- **Fix-delta 2 (`ebc5fc0..580a054`: the art pass), native + Codex DONE:**
  - The sea reflections stood under the terrace.
  - Two beacon bowls were buried in the land.
  - There was a slit beside the door.
  - The paving had a gap at the terrace/court seam.
  - The parapet stood inside the door court.
  - The fall shot lost the hero on a portrait screen. It now cuts.
  - The lamp sort allocated every frame. It is now an insertion sort.
  - The sea's fade went past the far plane.
  - `check.py` failed on a fall at the hole.
  - All are fixed in `c0124bf`.
- **Recorded, not fixed:**
  - Vertical look is ignored during shots.
  - Hero clips run at full speed in the .35 slow motion.
  - The weather and the fire fades are not restore-identical (cosmetic).
  - The Shadow's grip height after the 1.24 scale is unverified.
  - The lightning test cannot see a duplicate cue for a single flash.

### Live Test gate (tier: full exercise: look and play of a new place)

`check.py`, all parts, on `c0124bf`:

| Part | Result |
|---|---|
| keys, pad, touch | PASS |
| camera mouse, camera pad, camera touch | PASS |
| focus and hidden tab | PASS |
| held keys and cards | PASS |
| temple | PASS, 94.5 s by keys, sea reached, `won` |
| temple_touch | PASS, 29.6 s |

- In the real browser, the dash avoided the slam, the jump avoided the sweep, and standing still was hit.
- `npm test`: 37/37. `npm run build`: passes.
- No console errors.
- I looked at frames of every beat at 1440x900 and 390x844 after each pass.
- Final frames are kept with the lane's evidence: the opening, the terrace walk and the terrace view, plus `check.py`'s climb, hole, fight, terrace, slam, sweep, last and fall for keys, and climb, fight and hole for touch.

### Speed and budget
- **Phone tier**, headless Chrome on this PC, in-page renderer counts (shadow and post passes included):
  - 61 to 93 draws (limit 120)
  - 297k to 328k triangles (limit 450k)
  - resident 70.8 MB: targets 49.7, textures 10.7, buffers 10.3 (limit 90)
- **Mac M1** (`tools/bench.py` run on the Mac), measured before the art pass:

| Browser | Size | p95 | Missed | Result |
|---|---|---|---|---|
| Chrome | 1440x900@2 | 16.7 ms | 0% | steady |
| WebKit | 1440x900@2 | 19 ms | 0.12% | steady |
| WebKit | 430x932@3 | 18 ms | 0.12% | steady |

- **Not measured:** the Mac after the art pass (8 lamp lights, island). A real iPhone (never, by the person's rule). Playwright WebKit is not Safari, and the phone sizes are emulated.

### Ranges no first-order pass read
- `ebc5fc0..580a054` was read only by fix-delta reads.
- The fixes of the last read, `580a054..c0124bf`, were read by nobody.

## Lane temple: speed on the Mac after the art pass (updates the receipt above)

- **Head:** `c0124bf`. Mac M1, `tools/bench.py` run on the Mac itself, temple route (stairs, court, Shadow).
- **Meadow route** on the same build, for comparison.
- **Lamps:** 8, on every tier. No tier row was needed (see the verdict).

### Temple route

| Device | Size | Tier and picture | Missed | p95 | Longest frame in each part |
|---|---|---|---|---|---|
| Chrome | 1440x900@2 | 2, 1788x1118, full | 0.00% | 16.8 ms | 16.8 ms |
| Chrome | 430x932@3 | 1, 679x1472, full | 0.00% | 16.8 ms | 16.8 ms |
| WebKit | 1440x900@2 | 2, 1788x1118, full | 0.15-0.30% | 19 ms | 24-39 ms |
| WebKit | 430x932@3 | 1, 679x1472, full | 0.00-0.15% | 18 ms | 20-29 ms |

### Meadow route, same build, for comparison

| Device | Size | Tier and picture | Missed | p95 | Longest frame in each part |
|---|---|---|---|---|---|
| Chrome | 1440x900@2 | 2, 1788x1118 | 0% | 16.7 ms | 16.8 ms |
| WebKit | 1440x900@2 | 2, 1788x1118 | 0-0.33% | 18-19 ms | 24-44 ms |
| WebKit | 430x932@3 | 1, 679x1472 | 0-0.55% | 18 ms | 23-40 ms |

### Verdict
- The temple gets the same tier and the same full picture size as the meadow on every device.
- Missed frames are under 0.5% in every temple part.
- No frame is over 50 ms after the first second of a part.
- The one long frame is in the first second of the route's first part: 150 ms in Chrome desktop, 117 ms in Chrome phone. The meadow route shows the same 150 ms at its start, so it is the route's start and not the temple.

### Not measured
- A real iPhone, by the person's rule.
- Playwright WebKit is not Safari.
- The phone sizes are emulated.

