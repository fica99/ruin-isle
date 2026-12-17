# Design: Island Horde prototype

## Question it answers
After a lost run, does the player want another because "next time I will choose differently"? KEEP: understands in 30 s without help, starts a second run unprompted, and can name an upgrade they want to try. KILL: choices feel the same, or the fun needs far more content. Throwaway code; a keep leads to a rewrite.

## Place and stack
`prototypes/island-horde/`, own package, same stack as `landing/`: three 0.187, esbuild 0.28, plain ES modules, no framework, no physics engine. Scripts: `test` (node --test), `build`, `serve` (127.0.0.1, PORT or 4190), `balance` (bots, prints a table). `BRIEF.md` in Russian. In-game text in English.
Pieces that already work may be copied from the dropped prototype with `git show 70e8a54:prototypes/planet-snake/<file>`: build script, WebAudio beeps, touch and keyboard handling, the lighting approach, animals made of simple shapes. Copy, do not import.

## Files
- `src/sim.js`: pure simulation on the island plane (x, z), no three/DOM. `createRun({seed, tuning})`, `step(run, {x, z, dash})` at fixed 1/60 s, `choose(run, index)`. Emits events for view and sound. Owns all rules.
- `src/enemies.js`: the enemy state machines. `src/upgrades.js`: upgrade data. `src/tuning.js`: every gameplay number.
- `src/input.js`: keyboard, touch and gamepad into one `{x, z, dash}` plus menu actions (left, right, confirm); cleared on blur and disconnect.
- `src/view.js` (three, reads only), `src/sound.js`, `src/main.js` (states ready, playing, choosing, paused, dead, won; fixed-step loop, interpolation, catch-up cap; HUD and cards in HTML; best result in localStorage).
- `balance.mjs`: bots on the simulation.

## Rules (validated numbers; "surface" distances are centre to centre)
- Island: flat disc, radius 16, no obstacles in play. The hero slides along the rim, a dash stops at it.
- Hero: radius 0.45, speed 6, 5 hearts. A hit costs 1 heart, then 0.9 s immunity; one hit per immunity window. Analog move, diagonal not faster. Dash 3.6 units in 0.18 s, immune while moving, cooldown 1.6 s from its start, press buffered 0.12 s.
- Attack is automatic and resolves at fire time (the flying spark is only a picture): nearest living enemy within 8 units, 10 damage every 0.55 s, stable tie order, carries the fraction of a tick, fires at once when a target returns. Visual knockback never enters the simulation. Enemy separation never pushes the hero.
- Enemies:
  1. Blob: hp 10, speed 2.8, radius 0.5, walks at you, hurts by touch.
  2. Boar: hp 30, radius 0.7, speed 3.2. At 6 units it locks and shows its line (clipped at the rim) for 0.7 s, charges 12 u/s for up to 8 units, stops at the rim, then is dizzy 0.9 s.
  3. Spitter: hp 20, radius 0.5, speed 3. Comes closer above 6.5 units, backs off below 4.5, holds between. Lobs only in that band, at most every 3 s; the mark locks when the ball leaves, flight 1.1 s, blast radius 1.2.
  4. Boss, King Blob: hp 900, radius 1.8, speed 3.4. Within 6 units it alternates a slam (2-unit circle locked at your position, 1.0 s warning, one hit) and one charge (boar rules, 0.9 s warning, its own width), 1.3 s recovery after each. Takes damage all the time. No ring, no helpers, no second phase.
  Only one special attack (line, ball or slam) is active at a time: enemies take turns through one shared token, so each can be read and dodged by walking. A warning lasts exactly as long as the danger.
- Separation through a spatial hash. Cap 120 alive.
- Waves, fixed counts, seeded order and angle: 18 blobs (last entry at 22 s); 21 + 3 boars (30 s); 27 + 4 boars + 2 spitters (37 s); 35 + 5 + 4 (43 s); 44 + 7 + 5 (50 s). First entry at 0.8 s. A new enemy type enters early in its first wave; the last entry is a blob; entries are spaced by the health already scheduled.
- Entry: 0.8 s harmless mark at the edge, 6 units from the hero checked again when it becomes real; blocked entries move and stay due. Budget is counted when the enemy becomes real. A wave is clear when queue, marks and living enemies are all empty.
- After every wave, the fifth too: 1 s breath, hazards cleared, then one of three different cards, none already full; the simulation and all timers stand still. Hearts, cards and the rest of the dash cooldown carry over. Then the boss. Boss death ends the run and clears all danger; if hero and boss fall on the same tick, the hero wins.
- Cards, 6, ranks I-III:
  - More Sparks: a second spark hits one other enemy within 8 units of you and 2.5 of the first target for 4 / 6 / 10. Never the same enemy.
  - Quick Hands: attack rate +25 / +50 / +75%.
  - Star Ring: stars circle you at 2.6 units and hurt every enemy inside for 3 / 4 / 5 each 0.75 s, one shared timer per enemy.
  - Thunder: every 3 s strikes the enemy with most neighbours within 1.6 units (ties: nearest) and those neighbours for 10 / 15 / 20.
  - Fire Dash: a dash leaves a trail, half width 0.55, for 2 s: 6 / 8 / 10 damage per second in 0.25 s ticks, one tick per enemy however many trails overlap.
  - Big Heart: +1 heart and heal 2, never above the new maximum. The only healing.
- Arithmetic: base 18.2 damage per s; at 80% uptime the five waves clear in about 25, 33, 40, 46, 54 s (197 s); the boss at 65% uptime takes 61-76 s; a full run 4-5 minutes of play. These numbers may be retuned after playing, with the reason in BRIEF.md.
- Dodging by walking only, after 0.35 s to react: boar 2.1 units against 1.15 needed, boss charge 3.3 against 2.25, slam 3.9 against 2.45, ball 4.5 against 1.65.
- Seeds: separate streams for wave order, entry places and cards, so a different card never changes the next wave. "Play again" rolls a new seed. A dash press from the fight must be released before it can confirm a card.

## Look and feel (simple shapes, one art direction)
A sunny toy island floating over a sea of clouds. Fresh grass, cream cliffs, warm sun, soft shadow. Hero: small, dark navy cape and white face, the only dark figure, so you never lose them. Monsters: round candy-coloured bodies with big eyes, each type its own silhouette. One rule for effects: everything yours is pale gold, everything that can hurt is hot coral, and nothing else uses these two.
- Camera: fixed high three-quarter angle, smooth follow, at least 8 units of ground visible around the hero in every direction on both 1440x900 and 390x844, camera lag included. An active threat whose source leaves the frame gets an edge marker.
- Enemies, sparks and fire are instanced. Target: 60 fps with 120 enemies on this computer, p95 frame under 16.7 ms.
- Feedback: enemy hit = white flash, squash, small knockback; death = pop and puff; hero hit = short freeze, shake, heart breaks; wave cleared = short breath before the cards; cards show name, one short line and level dots. Sounds made in code, limited per frame so a crowd does not roar. prefers-reduced-motion removes shake and freeze.
- Controls: WASD or arrows + Space; gamepad left stick + A or RB, cards with stick or d-pad + A, Start pauses; touch: a stick appears under the left thumb, a dash button on the right. Cards also by click or keys 1-3. A dash held since before the cards never picks one. The hint on the ready screen matches the device last used.

## Observability
`window.__game`: read-only snapshot (state, wave, hearts, hero, enemies with type and state, threats, choices, upgrades, best, frame time). `?seed=` fixes the seed, `?wave=` starts at a wave with seeded upgrades, for checks.

## Tests (node --test, 12 scenarios and no more; related assertions live inside them)
1. same seed and inputs give the same run; a different card leaves the next wave's order unchanged
2. the hero stays on the island and slides at the rim; diagonal input is not faster
3. dash: distance, rim stop, immunity, cooldown, buffered press
4. a touch costs one heart and immunity holds; the last heart ends the run
5. the automatic attack picks the nearest enemy in range, breaks ties the same way, holds its rate, never fires at nothing
6. a boar follows the line it showed and ends dizzy; walking sideways after 0.35 s escapes, at the rim too
7. a spitter keeps its band without flickering; its ball hurts only inside the mark; only one special attack is ever active
8. the boss alternates slam and charge with their full warnings, both escapable by walking
9. a wave spawns exactly its counts, never within 6 units, never over a saturated cap, late entries stay due, and it ends only when all is empty
10. cards: three different, never a full one, time stands still, the chosen one applies, a held dash does not choose
11. every card changes its measured effect at each rank and stacks as written
12. beating the boss wins; a new run starts with no leftovers

## Balance report (npm run balance, 200 seeds per line, a table, not a test)
Bots: standing still; a range-aware bot that stays in attack range, sidesteps warnings and dashes when cornered; the same one taking a given card whenever offered, on the same seeds. Show per line: wave reached, boss reached, wins, clear times, hearts lost, boss time, damage by source. Aim for the range-aware bot: boss reached in 30-60% of runs, wins 5-25%, full run 4-6 minutes. Compare cards by the absolute change in wins; fix a card that is clearly useless or clearly a must.

## Live check
Playwright, headless Chrome, built `dist/`, fresh context, 1440x900 and 390x844 touch, plus one run with a simulated gamepad: start, move, dash, finish wave 1 by real input, choose a card on each device, get hit, die, restart in under 1 s, best result survives a reload, pause on hidden tab, focus loss and gamepad disconnect, one uninterrupted seeded run from the normal start to a boss victory by a script that only uses game inputs, no console errors. p95 frame time on wave 5 and on a 120-enemy fixture, with device, size and pixel ratio. Screenshots of ready, wave 1, wave 5, cards, boss, result on both sizes and a short motion capture, looked at and improved.

## What only the person can tell
Whether moving, dash and automatic attack are clear in 30 s, whether a death can be explained, whether they pressed play again unprompted, and then which card they want next and why. The PR body says so.
