# Lane sim: levels, the jump, the temple level (rules only)

PR: "Split the rules into levels, add the jump and the temple level". Base main. One PR because the level interface is proven only by a second level.

Owned: src/geometry.js, src/levels/**, src/sim.js, src/enemies.js, src/cards.js, src/puzzle.js, src/tuning.js, src/world.js (goes away), src/input.js, test/**, docs/architecture.md (new, short, Russian: layers and the level interface), BRIEF.md controls table. In src/view/**, src/camera.js, src/sound.js: only import lines. In src/main.js: the input order, the snapshot, `?level=`; in public/: the third touch button and the key hints.

Approach
1. First commit: move only. world.js splits into geometry.js (clamp, smoothstep, noise, fbm, settle/slide/raycast made by makeGround({ walk, colliders })) and levels/meadow.js (places, land, height, walk, and the progress script that now sits in sim.js). Behaviour the same: all 12 tests pass with only import changes; a recorded run (seed, inputs) gives the same tick-by-tick state before and after except for the new fields.
2. Level interface as in the contract. sim.js loses every place name, gate name, step name. run.level, run.story. Meadow state (mirrors, beam, chests, solved, wave, stageAt) moves to run.story; the view and the __game snapshot read it there (the snapshot keeps its flat shape so that check.py keeps working).
3. Jump and falls in the hero's move: vertical speed and gravity per tick; grace and early press; one air dash; landing; holes; `safe`. Enemies do not jump or fall. In the meadow the jump clears nothing solid.
4. PLACES.shore and the cove: a sand beach in the south of the meadow with a walkable ramp to PLACES.start; found by a look at land()/height() round (-12, 99); the rest of the island keeps its heights.
5. levels/temple.js: land from the contract's table, script by steps with data for beats (numbers in tuning.js), shade and shadow on the same tell -> mark -> impact -> recover rails as the other enemies. The shadow cannot be killed: hits on it count (events `hit`), hp never drops below 1. The last blow and the fall are a timeline in ticks in run.story.
6. tuning.js: `jump`, `shade`, `shadow`, `temple`, `fire` (damage x2).

New tests (8, by name): meadow replay unchanged by the split; jump height, length, grace and kept press; the hole takes a walker and gives him back at the edge, a jumper crosses, and the required jump is at most .75 of the measured reach; an air dash once; a low mark misses a jumper and hits a walker; crumbling never reaches a running hero nor traps one who stands or walks back; the temple from start to end by a careful bot in the time window of the contract, for 20 seeds, and by one that does nothing but walk on and get hit (no dead end); JSON restore in each temple step. The existing 12 stay and may get jump inputs in their random bots.
Verification: npm test, build, check.py (all old parts; Space now jumps, so the player script dashes with Shift). Live Test tier: boot smoke plus the meadow played once by check.py keys and touch, and `?level=temple` runs without errors on whatever the view shows (the old stage is fine).
Keep out: no look of the temple, no menu, no save, no change to meadow balance.

## Refinements after validation (they win over the text above)
- puzzle.js moves with the meadow; mirrors use the level hooks aim/contact, card consequences onChoose. Spawn, collision and combat helpers are passed to or imported by level scripts from the rules, not the other way round.
- setup on a plain step change is forbidden: progress inside the meadow must survive as today. Checkpoints as in the contract are part of this lane.
- This lane may change src/view/** beyond imports only where it must to keep today's picture: readers of moved meadow state, and the hero's height from hero.py/hero.y (one interpolated pose for rig, hero, shared.uHero). The temple is not reachable in the browser in this PR; node tests prove it.
- Input: Space/A is one press for one context: confirming in a menu never jumps; pending presses are cleared on a change of state.
- The replay test compares normalized state and events against a recording made on 46a8a14 and kept as a small fixture.
- The temple tests use the real tuning, not a frozen copy. The careful bot jumps from a normal approach; a clumsy bot misses the jump three times, walks back into the crumbling edge and gets hit by every blow, and still reaches the end. Order of beats and the length of each are asserted, not only the total.
- Both blows: a test shows that a dash avoids the slam and a jump the sweep, and that standing still does not.
