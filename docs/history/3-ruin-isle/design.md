# Design: Ruin Isle, one slice

## Questions it answers
1. Is this the adventure feeling and the look the user means by "like Zelda"? 2. Does striking with a sword feel good? 3. At the end, do they want to see the rest of the island? KEEP: they say yes to the look, take a second run or ask for the temple. KILL: "not that", or the sword feels weak. A prototype: the look and the feel must be real, everything else may be thin.

## The slice, 4-6 minutes
1. Start on a grassy rise at golden hour. In front: the island, the sea, and the closed temple far away on its hill with a faint light above it. No text wall, only the controls hint.
2. A path through waist-high grass to the first ruin. Striking cuts grass; cut grass sometimes drops a heart when you are hurt. Three blobs on the way teach the sword.
3. The gate is shut. Puzzle: a beam of light leaves a sun crystal and must reach the gate's eye. Two old mirrors on the way turn 45 degrees each time you strike them. The right position is seeded, never already solved, at most 7 strikes away in total. The beam is always drawn, so a wrong turn explains itself. Solved: the gate grinds open and a small chest stands inside: first card, one of three.
4. The ruin court: the gate closes, two waves. Wave 1: five blobs and a raider. Wave 2: two raiders and a tusker, blobs in between. Then the big chest: second card, one of three, offers never repeat an owned card.
5. The Warden, a stone guardian, wakes at once in the same court, so the cards matter: hp about 45 s of good play.
6. It falls, the far gate opens, the camera lifts to the temple: its first of three lights is lit. "One light of three. The temple waits." Time, hits taken, cards, Play again.
A death puts you at the start of the current step with full hearts (puzzle state and cards kept); it is counted.

## Place and stack
`prototypes/ruin-isle/`, own package, same stack as `landing/`: three 0.187 with WebGLRenderer, esbuild 0.28, plain ES modules, no framework, no physics engine. Scripts test, build, serve (a plain static server that accepts any Host, HOST and PORT from env, default 127.0.0.1:4200). `BRIEF.md` Russian, `CREDITS.md` for every asset with source and licence. Working input, loop, sound and card code may be copied with `git show ed66988:prototypes/island-horde/<file>`. Copy, do not import.

## Files
- `src/sim.js` (pure, 60 Hz, plane x/z), `src/enemies.js`, `src/cards.js`, `src/puzzle.js`, `src/world.js` (pure: height function, shore, colliders, places), `src/tuning.js`.
- `src/input.js`, `src/camera.js`, `src/view/*.js` (terrain, grass, ruins, characters, effects, sky and sea), `src/sound.js`, `src/main.js`.
- `assets/` build inputs and `tools/*.py` for headless Blender: clean, recolour, shrink; output small GLB files in `public/`. Whole download under 6 MB.

## Rules
- Movement relative to the camera, speed 5.5, accelerates in 0.08 s, turns fast. Walls, mirrors and pillars are circles and boxes; you slide along them. The shore and cliffs stop you. No jump, no swimming, no falling.
- Sword: three-strike chain, each pressed. Windup 0.07 / 0.07 / 0.12 s, active 0.10 s, recovery 0.16 / 0.16 / 0.30 s; a press during a strike is kept for the next. Reach 2.2, arc 120 degrees (third 200). Damage 10 / 10 / 20. The strike turns you towards the nearest enemy within 3.2 units and 70 degrees of where you push or face, and steps 0.6 forward, never into a wall. Each strike hits an enemy once. Pushes light enemies 0.6, interrupts blobs and raiders except during their strike.
- Dash 3.6 in 0.2 s, no damage during it, cooldown 0.9 s, cancels recovery but not the active part.
- 5 hearts, 0.9 s safe after a hit. Blob, raider and tusker drop a heart sometimes, only when hurt (seeded, at most 3 in the court).
- Enemies: blob (hp 20, hops at you, harmless until it lunges with a 0.45 s squash); raider (skeleton with a blade, hp 40, circles at 3.5, comes in, raises the blade 0.55 s, strikes 2.0 reach, open for 0.8 s); tusker (hp 50, line 0.7 s, charge 11 for 8 units, dizzy 1.2 s when it hits a wall, 0.8 s otherwise). At most two may attack at a time, and their hits never land within 0.4 s of each other.
- Warden: hp 420, speed 2.2, three moves with clear poses: overhead slam (circle 2.4, 0.9 s), sweep (front half circle 3.4, 0.7 s, step back or dash through), and after two of those a ground wave: three stones in a line, 0.6 s apart. Tired for 2.2 s after the wave, takes 1.5x then. Cannot be interrupted.
- Cards, 6, one rank: Long Edge (reach and arc up), Wind Cut (third strike sends a blade of wind 6 units, 15), Ember (strikes burn 12 over 3 s, sets grass alight in a small circle), Storm Step (a dash through enemies strikes them for 15), Stone Heart (+2 hearts, heal 2), Quick Hands (chain 25% faster).
- Seeded: mirror solution, offers, drops, wave order. Same seed and inputs give the same run. "Play again" rolls a new seed.

## Camera and controls
- Third person, behind and above, distance 7.5, pitch about 24 degrees so sky, sea and temple stay in the picture; in the court it eases to 9.5 and 34 degrees. It follows with a spring, swings softly behind your run, and gives way to your hand for 2 s after you turn it. It never enters a wall or the ground; pillars in between fade.
- Keyboard and mouse: WASD, mouse turns (pointer lock after Play; drag also works), left button or J strikes, Space or Shift dashes, Q and E turn the camera without a mouse. Gamepad: sticks, X strikes, A or B dashes, Start pauses. Touch: left thumb stick, strike and dash buttons right, drag elsewhere turns. Playable with the keyboard alone on a laptop.
- Cards: as in the last prototype; a held strike or dash never picks one.

## Look (this is half of the question)
Own world, hand-painted cartoon at golden hour. References for the feeling only: open air, wind, old stone, quiet before a fight. Nothing recognisable from Zelda: no green tunic, no triangle emblem, no pointed ears, no blue glowing eye pattern, no names, no tunes.
- Hero: hooded rust-red cloak, teal scarf, short sword with a pale glow. Stand-in from KayKit Rogue Hooded with its own animations (idle, run, three strikes, dash, hit, fall, cheer), recoloured. Cloak or scarf moves.
- Light: two-to-three band toon shading with soft edges, warm key, cool violet shadow, rim light at the sun side, one shadow map that follows you. Painted clouds, sun glow, air that turns the distance peach and blue. Sea with foam at the shore.
- Grass: instanced curved blades in clumps, tens of thousands near you, wind waves rolling over the field, bends away from you and from strikes, is cut and flies, colour from the ground so it melts into it.
- Ruins: mossy pale stone, broken arch, pillars, steps, carved sun and wave motifs of our own, amber light in the carvings when something is solved. Built in Blender by script or in code, with bevels and worn edges, no bare boxes.
- Enemies in one family: blobs in plum, raiders as stand-in skeletons with moss and own colours, a stone-and-root tusker, the Warden built from the ruin's stone with an amber core that shows when it is tired. Danger marks stay coral, your power pale gold.
- Feel: strike trail, 0.05 s stop on hit (0.1 on the last), white flash, push, sparks, leaves; chest opening with light; a short letterbox for the gate, the Warden and the ending, skippable. Reduced motion drops shake, stop and letterbox moves.
- Sounds in code (wind, steps in grass, swish, clang, stone, chime). No music.
- Text: one characterful display face for titles, a quiet one for the rest; HUD nearly empty.

## Speed
60 fps at 1440x900 on this computer and on an Apple M1; grass density and pixel ratio step down by themselves when the average frame is over 18 ms for 2 s, and never flicker up and down.

## Observability
`window.__game` read-only snapshot (state, step, hero, hearts, enemies, warnings, mirrors, beam, cards, frame time, quality step). `?seed=`, `?step=` (grass, puzzle, court, warden, end) for checks.

## Tests (node --test, 12 scenarios and no more)
1. same seed and inputs give the same run
2. the hero never leaves the walkable land or enters a collider; diagonal is not faster
3. the strike chain: timing, kept press, each enemy hit once, the third is stronger
4. the strike turns to the right enemy and never steps through a wall
5. dash: distance, no damage, cooldown, cancels recovery only
6. a hit costs a heart, the safe time holds, a fall returns to the step with cards kept
7. every puzzle seed can be solved in at most 7 strikes, never starts solved, and the beam follows the mirrors
8. blob, raider and tusker warn for their full time, and walking or dashing away after 0.35 s escapes
9. never more than two attackers, and hits keep their gap
10. the Warden goes through its moves, each can be escaped, and it is open after the wave
11. cards: three different, none owned, time stands still, each changes its measured effect
12. the steps run in order from start to end, and a new run is clean

## Live check
Playwright, built output, fresh context, 1440x900 and 390x844 touch, and a simulated gamepad: the whole slice from start to end screen by a script that only uses game inputs; keyboard alone once; camera by mouse, stick and drag; strike, cut grass, solve the mirrors, both chests, a death and return, the Warden, the ending, Play again, pause on hidden tab, focus loss. No console errors. Frame time p95 in the grass, in wave 2 and against the Warden. Screenshots and a motion capture of each step on both sizes, looked at and improved until a stranger would call it a real game, not a demo.

## What only the person can tell
Whether this is their "Zelda", whether the sword feels good, whether they want the temple.

## After validation (this section wins over everything above)
`codex-validation.md` next to this file is part of the design. Its table "One set of starting numbers", its "Rules to settle", its mirror layout and its tests advice replace the numbers and rules above wherever they differ. Retuning after play is allowed, with the reason in BRIEF.md. Decisions of the driver:
- Cut: hearts from grass and enemies, random wave content, extra blobs, spreading grass fire, letterbox for the gate. On the path: two blobs, apart. One heart between the waves. Full hearts on entering the court, the Warden, and on every retry.
- Court: wave 1 is 3 blobs and 1 raider, wave 2 is 1 blob, 1 raider, 1 tusker. Then the second card, then the Warden. Seeded: offers and the mirror start (2-5 strikes; the very first visit A one strike, B two).
- Keep the Warden, the look at the temple at the start, and the ending with the first light; the ending may move the camera for up to 5 s, skippable.
- Mirrors: the 45-degree layout from the validation, scaled to the place, with a clear bright face and a socket that lights when fed. The only words: "Strike to turn" near the first mirror.
- Speed: the limits are the measured frame times (M1 at 1440x900: p95 interval at most 18 ms; phone tier steps down to a steady 30). The blade, triangle and draw counts in the validation are a start, not a cap: the field must read as deep, dense grass, so spend every spare millisecond there first.
- Wind Cut only from a strike that touched an enemy; Storm Step once per target per 2.5 s; Ember refreshes, never stacks.
- The 12 test scenarios stay 12; the validation's cases go inside them.
