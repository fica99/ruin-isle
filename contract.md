# Shared contract: levels, stages, flow

Every lane implements against this file. A change to it is the driver's. All names, comments and commit messages in the repo are plain English, in the style of the code that is there (short functions, one-line comments that say why). Text inside the game is English. Docs are Russian, simple sentences.

## Layers

```
src/geometry.js          clamp, smoothstep, noise, fbm, makeGround(): settle, slide, raycast over any level
src/levels/index.js      LEVELS { meadow, temple }, levelOf(run)
src/levels/meadow/       land.js (PLACES, PATH, COLLIDERS, height, land, walk: was world.js), script.js (was in sim.js), puzzle.js
src/levels/temple/       the prologue: land.js, script.js
src/levels/ground.js     run.level -> its land (so that enemies.js needs no script); everybody else goes through levels/index.js
src/script.js            what a level script may do: gate, changeStep, heal, offer
src/sim.js enemies.js cards.js tuning.js     rules; know levels only through the interface below
src/camera.js            the rig; takes level and stage.camera, no place names inside
src/view/view.js         renderer, hero, foes, effects, post, pace; loads and shows stages
src/view/stages/meadow/  ground, grass, ruins, sky parts of the island
src/view/stages/temple/  stairs, courts, facade, rain, fires, shadow
src/view/pace.js         pure: frame times in, quality and resolution out
src/sound/               engine, effects, score
src/app/                 flow (pure state machine), save, settings, screens (DOM)
src/main.js              wires the above, owns the one frame loop
```
Direction of imports: main -> app, view, sound, sim. view -> levels, geometry. sim -> levels, geometry, tuning. levels never import view, app or DOM. Nothing below main imports app. No module-level mutable game state outside view resources.

## Level (pure, deterministic, 60 Hz)

```js
{
  name: 'temple',
  steps: ['climb', 'fight', 'terrace', 'shadow', 'fall'],   // in order; ?step= and a retry start at one of them
  rules: { jump: true, hearts: false, fire: true },           // meadow: { jump: true, hearts: true, fire: false }
  start(step, from) -> { x, z, fx, fz },
  height(x, z),                  // where feet stand
  walk(x, z),                    // < 0 inside the walls you slide along (distance-like); parts overlap, so there are no seams. Holes lie INSIDE it
  hole(x, z, run) -> bool,       // no ground under this point: you fall. Asked for the hero's centre. The meadow has none
  colliders,                     // as today; gate boxes count while run.gates[name] is not 'open'
  setup(run, step, events),      // places the actors of a step; on a new run, a retry or a checkpoint, never on a plain step change
  update(run, events),           // the script, once per tick after the bodies moved
  // optional: what only this level knows
  solids(run), story(run), keep(run) / kept(run, data),      // moving solids, first story state, its own part of a checkpoint
  onChoose(run, id, events), aim(run, shape), contact(run, shape, events)   // the meadow's cards, mirrors
}
```
`run` stays plain JSON (restore from JSON gives the same run). It has `run.level` (a name), `run.story` (the level's own plain state), and `run.pace` (1, or less for slow motion: main feeds the loop `real * run.pace`).
`createRun({ seed, level = 'meadow', step, from, checkpoint })`. status: 'play' | 'choosing' | 'down' | 'won'.
Checkpoints: sim sends the event `checkpoint` at each step entry and after a reward is taken; `checkpoint(run)` gives a small plain object { v, level, seed, step, cards, solved, chests }, `createRun({ checkpoint })` checks it and restores exactly that, the fights of the step start again. An invalid one throws nothing and gives null from `readCheckpoint(value)`.
`run.pace` touches only how fast main feeds ticks, never the ticks themselves, the input, the camera hand or the music.

### Hero additions
`hero.y, hero.py` feet height now and a tick ago (the view interpolates them, it never asks the level for the hero's height), `hero.vy`, `hero.air` (ticks in the air, 0 = on the ground), `hero.safe {x, z}` last firm spot, state gains 'fallen' (over a hole, going down, then back at `safe`) and 'held' (a scripted beat moves the body, input is ignored).
Input order to `step`: `{ x, z, strike, dash, jump }`.
Jump: apex about 1.25, air time 40 ticks, full air control, 6 ticks of grace after an edge, an early press is kept for 8 ticks. Reach is 3.67 m at full speed, about 3.4 m from rest; a required jump asks for at most 65% of that for the centre, without dash and without grace. A dash along the ground stops at the edge of a hole as at a wall. One dash per jump is allowed in the air and does not lose height while it lasts. A strike pressed in the air is done on landing. A mark with `low: true` does not touch a hero higher than .35 above the ground.
A fall costs nothing where `rules.hearts` is false, else one heart (no meadow edge is open in this run, the rule is only ready for it).

### Events added (all carry x, z when they have a place)
`jump`, `land {hard}`, `fell`, `back`, `checkpoint`, `crumble {z}` (one per metre of stairs lost), `out {index}` (a fire on the island dies, 0..3), `door`, `rise`, `broken` (the sword), `dark {index}` (a light of the temple dies, 0..3), `sea` (the body meets the water; `won` follows). All `tell` and `strike` events get x, z. `swing`, `hit`, `kill` carry `fire: true` where the sword burns. `tell`/`strike` as today with `enemyType: 'shadow'`, `move: 'slam' | 'sweep' | 'last'`.

## Temple: numbers (metres; north is -z, up is y)

Centre line, half width, height between the points is linear:
| part | from | to | y | half width |
|---|---|---|---|---|
| start plaza | z 10 | z -10 | 0 | 5.5 |
| flight 1 | z -10 | z -46 | 0 to 13 | 3.6 |
| landing | z -46 | z -56 | 13 | 4.6 |
| flight 2, crumbles | z -56 | z -92 | 13 to 26 | 3.6 |
| landing | z -92 | z -97 | 26 | 4.2 |
| HOLE | z -97 | z -99.2 | - (walk stays < 0 here) | 4.2 |
| landing | z -99.2 | z -108 | 26 | 4.2 |
| flight 3 | z -108 | z -124 | 26 to 32 | 3.6 |
| apron | z -124 | z -128 | 32 | 3.6 |
| fight court | centre (0, -135) | radius 10 | 32 | - |
| terrace, runs east | x 9 | x 41 at z -135 | 32 to 33.5 | 3.2 |
| door court | centre (52, -139) | radius 12 | 33.5 | - |
| threshold | z -149 | z -153 at x 52 | 33.5 | 2.5 |
| temple front | wall at z -153, door in it at (52, -153), 5 wide, 8 high | | | |
Start (0, 4) facing -z. Gate box 'court' between fight court and terrace at x 9.6. The side you are thrown off: south-east of the door court, over the sea (y -6 at the cliff foot, far below).
Crumble: starts when the hero passes z -62. The edge `story.crumble` (a z) starts at -56 and moves north at 4.4 m/s in whole metres, only ever north; it waits while the hero is less than 5 m ahead of it; it ends at z -97. Everything from z -56 to the edge is a hole. `story.lost[i]` is the tick at which metre i fell (the stage works out every falling block from it, so a restored run looks the same). `safe` is moved to 3 m north of the edge when its own ground is lost.
Fires on the island, seen from the terrace to the south-east: story.fires = [1,1,1,1]; fire i is due when the hero has passed x 14, 20, 26, 32; due fires go out in order, at least 1.2 s apart, and the shadow does not rise before the fourth is out.

### Timeline (docs/prologue.md is the law; a first-time player takes 2:00 to 2:50, the test bot 1:20 to 2:30)
climb (walk, look; jump over the hole) -> fight (one shade, then two; 'shade' is a raider of shadow: raider moves, hp for two burning chains) -> terrace (no enemy; the fires die; door court ahead) -> shadow: rises 3 s; 'slam' (a circle, dodge by dash), then open 3 s; a slam that hits you is done again, at most 3 times in all; then 'sweep' (low, jump over it) by the same rule; then 'last': run.pace .35 during its windup only (60 ticks), the blow always lands and the sword breaks -> `broken`, run.pace 1 again -> fall, 600 ticks at normal pace: hero is 'held' and thrown over the edge, the temple's four lights die on named ticks, `sea`, 'won'. All of it is a timeline in ticks in tuning.js.
Being hit in the prologue pushes you back and never ends the run.

## Stage (what a place looks like)

```js
// src/view/stages/<name>/index.js
export const files = ['temple'];                 // GLBs this stage needs
export async function build(kit, files, breathe) // breathe(): await between heavy parts, so the page stays alive and the bar moves
  -> { name, group, mood, camera, views, update(run, frame), event(e, run, calm), fade?(eye, hero, dt), shot?(run, rig) -> bool, dispose() }
```
`kit`: renderer, shared uniforms, toon, stone, effects, tier limits. `frame`: { time, dt, real, mix, calm }.
`mood`: plain object of colours and numbers for sun, sky, air and clouds. view.setMood(mood, seconds) blends to it; all materials read it from shared uniforms (today they are GLSL constants).
`camera`: { pitch, length, lens, portrait, clip(pivot, direction, length, run) -> length } for the rig; the rig clips after a shot is blended in, too.
`cue(callback)`: a stage reports what it invents itself: { type: 'flash', id, x, z } once per lightning; main hands it to sound (thunder).
`views`: 2-4 { run, at, to } worst pictures; used to warm up shaders and to measure the device before play.
`shared.uFire`: vec4 xyz + strength, one warm point light without shadow that every toon material sees (the burning sword). `shared.uStorm`: lightning, 0..1 (uFlash is taken: it is the white flash of a hit).
view: `await view.load(name, progress)`, `view.show(name, run)`, `view.drop(name)`, `view.onLost(callback)`. One stage lives at a time: the old one is dropped before the next is built, so memory never holds two. Files may be fetched ahead (bytes only, no parsing).
Parts used by hero and foes everywhere (h_blade, r_blade, r_mask) leave ruins.glb for a small public/kit.glb. Each stage lists its files; foes of a stage are made while it loads (the temple needs two shades and the shadow, the meadow its own), none during play.
Owners: the stage lane owns the rig, post, pace and the interface; the temple lane only its stage, hero and foe poses; the clock is main's; a shot is a function of the sim's state and its ticks, or for the shore of { beat, time } from the shell.

## Steady frames
- Three clocks. Input is read in every rAF callback. The sim gets the real time that passed (capped after a hitch, jitter of the stamps smoothed without drift) in whole 60 Hz ticks. Drawing happens on every k-th callback.
- k from the measured rate of callbacks: k = max(1, round(rate / 72)) normally (60, 75, 90 -> every one; 120 -> 60; 144 -> 72; 240 -> 80), k = max(1, floor(rate / 30)) in the steady slow mode (never under 30; a phone in power saving gives 30 callbacks and gets every one). Measured again after a return to the tab or a lasting change.
- Tier (grass, shadow size, samples, glow, rain) is chosen before play by drawing `views` off screen and waiting for the card with a fence; it changes only between places. During play only the resolution moves, without allocating, in small steps. The slow mode comes only when the lowest resolution of the tier still misses.
- Limits: pixels of the scene 1.0 MP on phone tiers, 3.7 MP on the top tier; the canvas has its own cap (a 4K screen on a weak card works). All render targets, shadow maps and textures together at most 90 MB on phone tiers, 260 MB on the top tier, counted in code. The lowest tier has no samples and no glow. 120 draws and 450k triangles in view on phone tiers, 250 draws and 1.9M on the top tier.
- During play: no shader compiled, no texture or target made, no typed array allocated per frame, no DOM write when nothing changed, no CSS filter over the canvas.
- Files: at most 3 MB of downloads (as stored in dist) until the hero of the first launch can walk; temple.glb at most 1.3 MB and 120k triangles.

## Flow
loading -> prologue (level temple) -> water -> shore -> menu -> playing (meadow) -> result. Second launch: loading -> menu.
'water': a dark veil with slow bubbles made of DOM layers that only use transform and opacity (the compositor keeps them smooth while the main thread builds). Behind it the temple is dropped, the meadow built and warmed. It lasts at least 2.5 s and until the meadow's first frame is ready, also after a skip; a failed load shows Retry there. The shore is the beach south of the meadow's start and belongs to the meadow stage; `createRun({ level: 'meadow', from: 'shore' })` starts there and you walk up to the old start, no load, no cut.
`PLACES.shore` (a small sand cove with a walkable ramp up to PLACES.start) is made by the sim lane in height/walk.
The story has four fires; the far temple shows four lights (three towers and the dome). The end text becomes "One fire of four. The temple waits."
Continue without a checkpoint starts in the cove, with one it restores it. New Game clears the checkpoint and plays the prologue again.
The view only reports a lost context; the shell stops input and drawing and makes one recovery (reload into the checkpoint; an interrupted prologue starts again).
Controls: Space jumps, Shift dashes, J or left button strikes; pad A jumps, B dashes, X strikes; touch has a third button for the jump. In menus Space, Enter and A still confirm.

## Art direction
The same painted world at night in a storm: deep teal and violet darks, wet stone that catches a cold rim, and one warm thing in the picture, the fire of the sword and of the temple. Everything warm is hope; it goes out piece by piece. Own shapes only, nothing recognisable from Zelda or any other game. Readable first: the hero, the edge of the hole and every blow must be clear on a phone at arm's length.
The Shadow is a hooded shape of smoke about 6 m high with two ember slits; at its last blow the hood takes the outline of the hero's own hood (a hint for the end of the game).

## Amendments
- 17 Dec 2026, lane sim, agreed by the driver: temple split into land and script, ground.js, script.js, hooks solids/story/keep/kept, a ground dash stops at a hole.
- 17 Dec 2026, driver, for the test lab the person asked for (designs/lab.md): (a) main has ONE function that moves the game by a given time, `advance(ms)`: input poll, ticks, camera, screens, then draw; requestAnimationFrame only calls it. Timers of play, camera, input repeat and screens read one game clock (src/clock.js, `clock.now()`), never performance.now() directly; only the pace controller and the speed page read real time. Owner: stage; shell keeps it when it rebuilds main. (b) Every warning of an enemy has a `cast` id; its marks and its `tell`, `strike`, `stone`, `crash`, `hurt` events carry it. Owner: sim. (c) Stack order is now main <- sim <- stage <- lab <- temple, sound <- shell; after lab no lane adds its own way to drive the game, it extends the lab. (d) Normal visits never load lab files. Tests and tools owned by lab once it starts: tools/bench.py, tools/play.py, tools/fights.mjs, src/lab/**, test/lab.test.js, test/fights.test.js, .github/workflows/check.yml, docs/testing.md, AGENTS.md.
- 17 Dec 2026, from lane sim, agreed: `cast` is the id of the first mark of a tell. Events of setup come only on a retry: a stage reads the run's state in show() and never waits for `door` or `rise`. Marks: `low` on the sweep, `forced` on the last blow (it follows the hero). Enemy 'shadow': states wake, tell, strike, recover, 'tired' = open; `move`. temple story: { crumble, slip, crumbling, lost, fires, fireTick, fireDue, lights, sword, wave, waveAt, tries, from }. `rules.push`. Layout is exported as SPOTS and STAIRS from levels/temple/land.js.
- Driver's decision: gate 'smoke' at x 39.6 (hx .4, hz 3.6) shuts the door court from `rise` on, so the fight stays there; the temple lane draws it as a wall of smoke.
- 17 Dec 2026, the person's word: the first launch as a whole is the FTUE. docs/prologue.md becomes docs/ftue.md (links follow, the term is explained once in simple words), the save field is `ftue: 'seen'`, the check.py part for the whole first launch is `ftue`, docs/decisions.md records it with the person's words. Level and stage keep the name `temple`. On the screen the button says 'Skip intro'. Owner: shell. Branches and the run keep their names.
- 17 Dec 2026, driver: phone tier in the meadow: up to 160 draws and 600k triangles are accepted if the measured card cost on the M1 at 430x932@3 is at most 6 ms and memory at most 90 MB. The temple keeps 120 draws and 450k triangles.
- 17 Dec 2026, from lane lab, for temple and shell: play.py works (uv run tools/play.py start | look | do | press | tap | hold | menu | run | state | events | errors | stop; it builds with --lab into dist-lab/). In src/main.js `tick(order)` is the only caller of step(); keep `lab?.order(run)`, `lab?.stepped`, `lab?.chose`, `lab?.held`, openLab() and 'no save when lab'. The temple lane lets main read ?level= again (today `const level = 'meadow'`). New places add their goals to src/lab/places.js. New screens use real <button>s, headings, .hint / role=status. The shell adapts `browser_session` in tools/play.py to the new names of the flow's states in its own PR.
- 17 Dec 2026, from lane lab (npm run fights, 20 seeds): the temple takes careful 80 s (climb 32, fight 16, terrace 8, shadow 14, fall 10), clumsy 82 s [78-88]; the story hopes for 2:00-2:50 for a first-time player. Driver: the length is decided in the temple lane after the place can be seen and played, with play.py and a person's pace in mind; levers in this order: moments worth stopping for (the view up the stairs, the four fires, the Shadow's rise), then the fight, never empty walking or slower running. Target for the clumsy bot: about 100-120 s.
- 17 Dec 2026, from lane temple, for shell: main reads ?level= again; a 'won' outside the meadow goes to result() until the shell's water replaces it; the HUD shows hearts in the temple although rules.hearts is false: the shell hides hearts where rules.hearts is false.
- 18 Dec 2026, from lane stage (closed at b43ff29): limits as in the contract hold for the meadow (at most 120 draws, 433k triangles on the phone tier). view.render(run, mix, dt, real, calm); view.follow(run, mix, real, calm) moves the eye on every advance; createView({ pace, quality, picture }). No program, geometry or texture is made after show. Sound must build nothing on first use during play (a Warden tick took 36-40 ms in sound.event).
- 18 Dec 2026, from lane sound: main gets a pure `sceneOf({ state, level, step, story })` from src/sound/score.js; the shell passes its state names ('water', 'shore', 'menu'). The pad-only hint 'Press a key or tap for sound' is the shell's, driven by sound.state. Sound adds a case `sound` to tools/smoke.py, `sound.meter()` (made on first call only) and `npm run listen` (offline renders with limits; renders under .local, not in git).
- 18 Dec 2026, for shell from temple: hide hearts where rules.hearts is false; a 'Jump' hint before the hole (the gap reads small on a phone).
- 18 Dec 2026: the speed page measures with sound on after `sound.settled()` (sound's offline renders done), shows 'Preparing sound' and its length. Codex write runs can leave folders others cannot delete (.local/play): keep them out of its way.
- 18 Dec 2026, from sound: `new AudioContext()` costs 50-230 ms in Chrome on Windows and must happen in the first trusted press. The FTUE's opening holds still until the first input so that long frame shows nothing moving.
- 18 Dec 2026, driver: three look fixes found in the shell's live test go into the shell's PR, though they touch temple files (opening framing, the fall shot, feet on the shore), to avoid restacking the whole stack; the temple lane is closed. The braziers by the temple stay lit.
