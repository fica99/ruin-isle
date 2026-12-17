## Lane receipt: stage

**PR:** #4, branch `game/steady-stages`, base `game/levels-and-jump` at d18f558 (restacked from 46a8a14, then from e644bcc).

**State:** ran: implement, Code Review (native three angles plus Codex gpt-6.2-sol high, then a fix-delta round of each), Live Test (full exercise), readiness floor. Head b43ff296fe92277e0df647916a34f74e1039d012.

### What the PR does
- A place is a stage. The interface is described in `src/view/stages/index.js`. The meadow is the first stage. `view.load`, `show`, `drop`, `setMood` and `follow`. Moods are uniforms. `uFire` and `uStorm` are zero on the island. `kit.glb` holds the parts every place needs.
- `src/view/pace.js` (pure) handles the screen rate, the cadence, a snapped clock and the resolution. `src/clock.js` and `advance(ms, draw)` in `main.js`.
- The post chain uses packed R11F_G11F_B10F at one size per tier. During play only the drawn part moves, with no reallocation.
- Tiers are chosen while loading from the stage's views, measured with fences. The warm-up uses its own eye.
- Grass uses merged buffers, three shapes by distance, an early exit and batched far squares. The island needs fewer draws.
- The clouds close due south, and the cloud shader no longer unrolls.

### Limits written in code (`src/view/tiers.js`)
- Phone tiers: 120 draws, 450 000 triangles, 90 MB.
- Top tier: 250 draws, 1 900 000 triangles, 260 MB.
- The meadow meets the phone limits, with 120 draws at most and 433k triangles. The driver's wider allowance (160 / 600k at ≤6 ms on the M1) was not needed.

### Proof
- `npm test`: 28/28. `npm run build`.
- `check.py`, all parts (keys, pad, touch, camera, focus), passed on 2e73558 and on 8f15ae3.

**Picture parity** (8 fixed views at a fixed tier and time, 64 regions each, against 46a8a14):
- Mean ≤ 0.06/255 and worst region 1.5 before the restack.
- After the sim restack, trees match again (each plant kind has its own random seed). The flower scatter differs: the new cove changes which tests pass, and that cannot be undone.
- The fixes after that are pixel-identical (0.000).
- The sky seam strip, before and after: `.local/orchestrate/stage/sky-seam.png` (the one allowed difference).

**Lifecycle in Chrome:**
- load → drop twice, and a drop in the middle of a load: geometries, textures and programs return to 0/0/0.
- `setPicture` adds no program. No program, geometry or texture is created during a whole keys route (probe on every frame).
- A load in a hidden tab waits and then picks tier 3.
- Rotation while loading and while playing works. 4K gives a 2564x1442 target.
- A lost context gives one reload, and a second loss shows the message.
- A paused game draws 0 pictures.

### Speed (headless; Playwright WebKit is not Safari; no iPhone was measured)
Mac M1, whole route with fights, cold load. "Lost slots" means refresh slots in which no new picture came.

| Browser, size | 46a8a14 (frame p50/p95/p99/max, frames >50 ms) | Now (frame p50/p95/p99/max, frames >50 ms) |
|---|---|---|
| WebKit 1440x900@2 | 17/24/27/668, 14 | 17/19/22/66, 3; lost slots 33 of 7949 |
| WebKit 430x932@3 | 17/19/22/63, 3 | 17/18-19/20/47-77, 0-2; lost slots 11-15 of ~6500 |
| Chrome 1440x900@2 | 16.7/16.8/33.3/166.7, 5 | 16.7/16.8/16.8/16.8, 0 |
| Chrome 430x932@3 | 16.7/16.7/16.8/33.3, 0 | 16.7/16.8/16.8/16.8, 0 |

- In the phone size the scene now draws 1.0 MP instead of 0.4 MP. The card cost per frame on the M1 is 3.5-5 ms.

**Cold load to ready** (Mac, after the cloud shader fix):

| Browser, size | 46a8a14 | Now |
|---|---|---|
| WebKit desktop | 866 ms | 989 ms |
| Chrome desktop | 942 ms | 1435 ms |
| WebKit phone | 658 ms | 821-1463 ms |

- On this PC (RTX 2080, Windows, Chrome): 46a8a14 takes 6.5-6.8 s, HEAD before the fix 11-15 s, HEAD after the fix 3.9 s. All of it is compiling shaders on D3D.
- Load parts on the PC: 1.4 s building the stage, 0.75 s compiling, about 1 s warm-up and measuring.

**On this PC during play:** spikes of 50-230 ms were seen while two other check.py runs and a Codex run shared the machine. Every program, texture and buffer was already made, so these spikes are not compiles. No claim is made from this PC.

### Not checked
- A real iPhone and real Safari.
- A real GPU context loss (only the simulated one).
- A screen at 120 Hz or more in a browser (only in the node model of the pace).
- The 48/50 Hz slow mode keeps every refresh (written in a comment).
- The jitter seen in the WebKit route remains: WebKit hands out callbacks late and then catches up.

### Ranges no first-order pass read
- `7f4ade4..8f15ae3`: fixes of the fix-delta round.
- `8f15ae3..b43ff29`: the cloud loop fix, which is pixel-identical and was checked by parity and load timing.

### Accepted and left open
- `advance()` draws while paused when asked to.
- A true lag burst of 75 ms lowers the resolution one step.
- `setPicture` advances effects 40 steps.
- `drop` waits for a hidden tab's measurement.
- One resize can escape the last fence.
- `bench.py` has a process-scan guard of about 115 lines. The lab lane takes `bench.py` over.
- `kit` helpers are reachable two ways.

