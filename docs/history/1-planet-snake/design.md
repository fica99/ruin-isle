# Design: Planet Snake prototype

## Question it answers
Does a player want another run right after losing? KEEP: understands the goal within 30 s without help and restarts unprompted several times. KILL: needs explaining, or is only fun with more systems. Throwaway code; a keep leads to a rewrite.

## Place and stack
`prototypes/planet-snake/`, own package. Same stack as `landing/`: three 0.187, esbuild 0.28, plain ES modules, no framework, no physics engine. Scripts: test (`node --test`), build, serve (127.0.0.1, port from PORT or 4180). `BRIEF.md` in Russian (question, keep/kill signs, how to run, what to tune). UI text in Russian.

## Files
- `src/sim.js`: pure simulation, no three/DOM import. `createGame({seed, tuning})`, `step(game, turn)` at fixed 1/60 s, returns events (`pickup`, `death`). Owns all rules.
- `src/tuning.js`: every gameplay number in one object.
- `src/input.js`: keyboard (A/D, arrows) and touch (hold left or right half) to one `turn` in -1..1; cleared on blur.
- `src/view.js`: three scene, reads sim state, never changes it.
- `src/sound.js`: short WebAudio beeps synthesized in code, pitch rises with the tail; mute button. No audio files.
- `src/main.js`: states ready, playing, dead; fixed-step loop with interpolation, catch-up cap, pause on hidden tab; HUD in HTML; record in localStorage.

## Rules
- Head = unit vector `p` and unit tangent heading `h`. Turn rotates `h` about `p`; moving rotates both about `cross(p, h)` by `speed*dt/R`; renormalize and re-orthogonalize every step. No poles, no lat/long.
- Trail: head positions sampled by travelled arc length; follower i sits at distance `(i+1)*spacing` behind, interpolated on the sphere between samples. One sample per tick with its cumulative arc distance. Keep history of `(n+1)*spacing` plus the one older sample that brackets the query, so the next follower always has a real place. A new follower is solid from the next tick.
- Tick order: move, check death against the existing tail, then pickup, grow, spawn against the updated tail. Death wins over a pickup on the same tick.
- One friend on the planet at a time. Spawn by seeded rejection sampling: uniform on the sphere; hard minimum distance from the head and every follower, preferred distance band 2.8-7 first, then the whole planet under the same hard rule, both bounded. No legal point: no friend now, try again on later ticks. Never place one illegally. The first friend stands ahead and slightly to one side, in view.
- Pickup: arc distance head-friend below sum of radii. Score = friends collected.
- Death: shortest surface distance from head to any solid follower below the hit distance. No neck skip: the tuning keeps a short tail clear at full turn. Hit distance is a little smaller than the bodies look, in the player's favour. Followers are separate hit zones with `spacing <= 2*hit`.
- Speed rises slowly with score, to a cap.
- Win does not exist; the sphere fills up.

### Starting tuning (surface units, 60 Hz; arithmetic in codex-validation.md)
R 8; speed min(5.4, 4.2 + 0.15*score); turn 3.2 rad/s; spacing 1.05; radii head 0.42, follower 0.40, friend 0.38; pickup 0.80; hit 0.70; spawn at least 2.8 from head and 1.05 from followers. At full turn 7 followers are safe at base speed and 8 hit; at capped speed 9 are safe and 10 hit. These may be retuned after playing; the tests state the relation, so they must be updated with a reason.

## Look and feel (simple shapes, one coherent palette)
Golden hour toy diorama: cream-peach sky, deep teal planet, coral animals, warm low sun, soft shadow. Animals are built from spheres and cones with eyes and ears, hop while running with a phase offset down the tail. Surface has many small flowers and pebbles purely to show speed; none collide, and they must not read as obstacles.
- Horizon problem: the friend can be behind the planet. A tall soft light column stands over it and an arrow near the head points along the great circle towards it.
  The arrow is the tangent projection `target - p*dot(p,target)`, with a small dead zone at the antipode that keeps the last bearing. It must be enough without the beacon.
- Camera: elevated chase rig rebuilt every frame from the interpolated head pose, up reference = `p`, aimed a little ahead. Smooth only the heading inside the tangent plane, never the world position, so it cannot cut into the planet. Reset on restart. Portrait (390x844) must keep the head, the way ahead and the nearby tail in view: wider fov or further back.
- Feedback: pickup = squash and stretch, small puff, rising beep, number pop. Death = short freeze, one clear impact effect that shows which friend was hit, record shown. Restart by a fresh key press or tap after ~0.35 s (a key held since before death never restarts) or by a visible button. A one-line control hint on the ready screen. prefers-reduced-motion drops shake and puffs.

## Observability
`window.__game` gives a read-only snapshot (state, score, pose, follower count, target bearing, death cause, run number) and `?seed=` fixes the seed, for the browser check. The result screen shows the run number of this visit. No tuning panel: `src/tuning.js` is the one place to change numbers.

## Tests (node --test, 10 scenarios and no more)
1. head stays on the sphere with an orthogonal heading after 10 000 mixed steps
2. no input: after one great circle the head is back at its start with the same heading, having moved in between
3. left and right turns mirror each other
4. pickup adds exactly one follower and one score and spawns a new friend
5. trail growth: each new follower sits `spacing` behind the previous one, never stacked, after several pickups
6. a short tail never ends the run at full turn, both directions, at base and capped speed
7. a long tail ends the run: at full turn, and straight around the great circle
8. death and pickup on the same tick: death wins, no score
9. spawn is always legal; on a full planet there is no friend, the step still returns, and one appears when room frees up
10. same seed and inputs give the same game

## Live check
Playwright, headless, fresh context, built `dist/`, 1440x900 and 390x844 with touch: start, steer with real input to at least 10 friends (the script steers from the snapshot, fixed seed), die on the tail by a held full turn with the cause asserted, a steering key held past the lock does not restart, a fresh press does, score resets, the record survives a reload in the same context, a cancelled touch stops the turn, a really hidden tab freezes ticks with no catch-up, no console errors. Screenshots of ready, playing, long tail, dead on both sizes plus a short motion capture, all looked at and improved.

## What only the person can tell
Whether the goal is clear without help, whether the death felt fair, whether they pressed restart again unprompted. The script proves none of it; the PR body says so.
