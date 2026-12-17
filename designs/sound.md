# Lane sound: storm, fire, stone, music

PR: "Give the game a score, a storm and better wind". Base: the stack's head when it starts. Useful alone in the meadow (new wind, new clicks).

Owned: src/sound.js (goes away), src/sound/**, test/sound.test.js, the sound lines of src/main.js.

Approach
1. engine.js: one AudioContext, buses music and effects into a gentle limiter, volumes 0..1 each, suspend when the page is hidden or paused (a fade, then suspend), unlock on keydown, pointerup, touchend and click, resume after iOS 'interrupted', `locked` tells whether the browser still waits for a press. No sound before that, no error, no console warning.
2. Nothing recorded, no downloads, as today; but long things (wind, rain, sea, storm, music parts) are rendered once into buffers with OfflineAudioContext while loading or in idle time, so play costs a few buffer sources. At most 24 voices at once, the oldest quiet one goes first.
3. effects.js: events -> sounds, with a place (pan and distance from the camera). New: jump, land, fell, crumble, fire lit and burning sword, fires dying (a low breath and a string that stops), door, thunder after uStorm's flash with delay, shade, shadow (voice from filtered noise and low tones), sword breaking, sea, under water, cloth, menu move and confirm (soft wood and stone in place of the beeps), monsters' voices for blob, raider, tusker, Warden kept apart.
4. score.js: parts that fit each other in one key and tempo and are faded in and out by scene: 'storm' (drone and slow drum), 'fight' (adds pulse), 'hush' (one held string; each dying fire takes one voice away), 'shadow', 'silence', 'shore' (the theme: a simple own tune on a plucked string over soft pads; also the menu), 'meadow' (very sparse theme notes over wind).
   sound.scene(name) switches on the beat.
5. Own music only: the tune is made here, nobody else's.

Interface: createSound({ music, effects }) -> { prepare(), unlock(), locked, scene(name), event(e, ear), air(state), volume({ music, effects }), hold(on) }.
New tests (2): the table of events covers every event type the sim can send (or lists it as silent on purpose); the score's parts have the same bar length and no scene is empty except 'silence'.
Verification: npm test, build, check.py; an offline render of every scene and effect to WAV under .local with peak, loudness and clipping measured (no clipping; scenes within 3 dB of each other except hush and silence); the render of the theme described in words. Nobody can hear it here: the author's ear decides, say so. Live Test tier: boot smoke with sound on, on Chrome and Mac WebKit (context runs after the first key, suspends when hidden).

## Refinements after validation (they win over the text above)
- unlock() is called by main straight from trusted keydown, mouse pointerdown, pointerup and touchend; it never waits for preparation. Nothing sounds before the first press even where the browser would allow it. `state`: 'waiting' | 'running' | 'interrupted'; muted is something else.
- hold is split: paused(on) fades the world and leaves menu sounds; hidden(on) fades and suspends; on return the present scene is restored and stale cues are dropped.
- Thunder comes from the stage's 'flash' cue, once per id, with distance. Four fires take one held string down in four steps. 'broken', 'sea', silence, skip and reset act at once; only musical layers wait for the beat of the audio clock. run.pace does not change the tempo.
- scene(name, { fires }) can be called at any moment (late unlock, retry, skip) and sets the right mix.
- Steps: distance on the ground, reset in the air, on falls and jumps of place; the surface comes from main.
- Kept PCM at most 8 MiB; parts are short and mono where it does not matter; at most one buffer is rendered at a time, none before the first step of the hero.
- Out: monsters' voices of the meadow, a score for the meadow (the theme fades out after Continue), 'fire lit'.
- One named map from event to sound; an entry may be a function or a file name, so the author can replace any sound by a file.
- An old `ruin-isle.sound = off` means both volumes 0.
- More checks: no output before a press; output after key, mouse and touch; worst overlap (storm, fight, thunder, crumble) keeps headroom; frame times with sound on.
