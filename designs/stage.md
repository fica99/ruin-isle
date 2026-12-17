# Lane stage: places as stages, moods, steady frames, loading

PR: "Draw places as stages and keep the frame rate steady". Base main, later restacked onto sim. Useful alone: today's game gets steady frames and Safari headroom.

Owned: src/view/** , src/camera.js, build.mjs, serve.mjs, tools/bench.py (new), test/pace.test.js; in src/main.js only start-up and the frame function.

Approach
1. Move the island's parts under src/view/stages/meadow/ behind the Stage interface of the contract. view.js keeps renderer, hero, foes, effects core, post, rig, pace. No place name is left in view.js, camera.js, hero.js, effects.js, post.js: what they ask (FLOOR, COURT, gates, the thick front wall) comes from the stage or the level.
2. Mood: SUNLIGHT, SKYLIGHT, BOUNCE, the sky's colours, the air's density and the cloud colours become shared uniforms with the present numbers as the meadow's mood; setMood blends. The picture of the meadow must stay the same: compare frames of 6 fixed views before and after (mean difference under 1 of 255).
3. uFire and uStorm in toon(), zero by default.
4. pace.js, pure and tested without a browser:
   - rhythm: the screen's rate from the median of rAF steps; draw every k-th frame, k = max(1, round(rate / 72)); time given to the game is snapped to the rhythm so that rounded or jittering rAF stamps (Safari rounds to 1 ms) do not shake the motion; a real hitch is passed on, capped.
   - tier: chosen once per place from the measured cost of the stage's worst views; a hint of `auto` can be fixed by the settings (`sharp`, `smooth`) or ?quality=.
   - resolution: 20-frame windows; more than 15% late frames: one step down (8%) at once; 4 s without a late one: one step up (4%); a step that failed is not tried again for 30 s, twice failed not again in this place. Floor .55 of the tier's pixels.
   - at the floor of the lowest tier and still late: k doubles (steady 30) and stays for the place.
5. post.js: targets have the tier's largest size; the scene is drawn into a part of them (viewport and scissor) and the passes read that part with clamped uv, so a new resolution costs nothing. The canvas itself keeps one size, capped by the pixel budget of the tier, not by the pixel ratio alone (a 4K screen on a weak card must work).
6. Cost on phones: clouds in a smaller RGBA8 texture on the phone tiers (at most 12 MB with mips), grass squares with no grass are never drawn, the floor casts no shadow, no full redraw while paused (the last picture stays), matrices of still things frozen, `discard` only in materials that fade.
7. Loading: view.load reports real progress (bytes, then build steps, then shaders); building is cut into parts under about 30 ms so the bar moves; everything is compiled, uploaded and drawn once before `show`. view.drop frees all of it (renderer.info goes back to the count before).
8. Lost context: preventDefault, tell the app through view.onLost; the app reloads the page into the checkpoint (shell lane); until then main shows the old loading text and reloads.
9. tools/bench.py: the built game, fixed seed and path, on Chrome and on Playwright WebKit, sizes 1440x900@2, 430x932@3, 932x430@3, 3840x2160@1; with CPU slowed 4x in Chrome; prints p50, p95, p99, longest frame, late frames, tier, resolution over time, load time, draws, triangles, targets and textures. Runs here and on the Mac (ssh mac-agent, folder ~/src/ruin-isle-bench/stage).

New tests (5): rhythm for 60, 75, 120, 144, 240 Hz and a 30 Hz power-saving phone; snapped time sums to real time; resolution falls fast, rises slowly and never swings; a lone hitch changes nothing; steady 30 only at the floor.
Verification: npm test, build, check.py; the six-view picture comparison; bench before (main 46a8a14) and after on this PC and on the Mac in both browsers. Goal: Mac WebKit p95 at most 18 ms at 1440x900@2 and 430x932@3 (today 22 and 19), no frame over 50 ms after the first second, phone-size cost measured with the pace off at most 7 ms of card time on the M1 (an iPhone 14 Pro has roughly that card's lower half). Live Test tier: full exercise (drawing touches everything).

## Refinements after validation (they win over the text above)
- Cadence, clocks, limits and residency as in the contract's 'Steady frames'. The divisors in point 4 above are replaced by the contract's.
- Post chain: pick the format by measurement and support checks (RGBA16F with samples, a packed float format, or RGBA8 with the bright part kept in alpha); one chain for all stages; a documented fallback when half-float targets cannot be drawn to. Drawing into a part of a target only pays if the resolve and the last pass get cheaper too: measure it; if not, the adaptive tiers go without samples and use a cheap edge pass.
- Split ruins.glb into kit.glb and the meadow's part with a small script in tools/ (no Blender rebuild).
- Warm-up must not touch the live rig or run, must cover shadow pass, post passes and each effect, and waits with polled fences, not readPixels. The pools of foes are filled while loading, per stage.
- Persistent small misses count: 3 late of 20 in three windows in a row is a step down, too.
- Parity pictures: fixed tier, time, camera; compare per region (8x8 grid), not only the mean.
- bench.py reports missed draw slots, the longest run of misses, CPU time of a frame, resident bytes, and walks the whole route. It uses input that works in WebKit as well (no CDP there). Playwright WebKit is not shipping Safari and no iPhone is measured: every report says so.
- Keep the fix for paths with spaces in build.mjs; serve.mjs sends Content-Length; without a length the bar is indeterminate.
