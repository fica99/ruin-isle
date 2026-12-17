# Lane temple: the look of the prologue

PR: "Build the temple at night". Stacked on stage (which is on sim). Playable at ?level=temple.

Owned: tools/temple.py (Blender, on top of tools/stone.py), public/temple.glb, src/view/stages/temple/**, new hero clips through tools/characters.py and public/hero.glb (Jump_Start, Jump_Idle, Jump_Land from the same CC0 KayKit file; also Sit_Floor_Down, Sit_Floor_Idle, Sit_Floor_StandUp for the shell lane), src/view/hero.js (jump, fall, held poses; the burning and the broken sword), src/view/foes.js (shade and shadow), src/view/effects.js (fire, embers, crumbs, splash), CREDITS.md.

Approach
1. Read the art direction of the contract and the skills threejs (aaa-graphics-builder, aaa-vfx-builder), blender, game-visuals. First a grey version of the whole path at true scale with the camera, played with the sim; then dress it.
2. Blender script builds, in the stone language of the ruin: flights with worn steps, side walls, landings with braziers, the broken edge at the hole, fight court with a sunken sun of its own, terrace with a low open parapet, door court, the temple front with its door, two near towers and dome. One material, vertex colours as in ruins.glb, packed by tools/pack.py. At most 1.3 MB, at most 220k triangles for all.
3. Crumbling: flight 2 is blocks in one instanced or batched mesh; each block's fall is worked out in the vertex shader from its own z and the time the edge passed it. No physics, no per-block objects. Dust and sound hooks from `crumble` events.
4. Night mood with storm clouds, sea below, rain as one instanced draw that follows the camera (count by tier, none needed for play), lightning by uStorm with a slow irregular rhythm (never faster than 3 flashes a second; calmer with reduced motion), wet stone.
5. Fire: the sword's flame (a few shaped sheets with noise, no texture files), embers, uFire light on stone and foes; braziers; the temple's lights as tall beams that everything looks up to.
6. The island from the terrace: far shapes of the other places with four tall fires; each dies with smoke, its reflection goes, the mood gets one step colder.
7. The shadow: a cloak of smoke in one mesh moved in the vertex shader (hood, shoulders, two arms with blade-like sleeves), ember slits, melting edges without stacked transparent layers; clear poses for slam, sweep, last; burning holes where the sword cut it. Marks on the ground as for other enemies, the low sweep reads as a low ring to jump.
8. Shots, short, always from the sim's beats: first second behind the hero with the temple above; the four fires (the camera leans, the hand still wins); the shadow's rise; last blow in slow motion; the fall; the lights going out; under water to dark. Reduced motion: held still shots.
Budgets and stage interface as in the contract.

New tests (2): the GLB's walkable surface matches levels/temple.js (height at 200 points within .08 m, walls where walk is 0); every mesh named by the stage exists in the GLB and the triangle and byte budgets hold.
Verification: npm test, build, a new check.py part `prologue` by keyboard and touch (walks, jumps, fights, dodges by inputs only; from start to the sea), bench with the temple views on PC and Mac, frames of every beat looked at on 1440x900 and 390x844 and improved until they stand next to the meadow's. Live Test tier: full exercise.
The lane may write visual tuning itself (shader numbers, placement, colours, Blender script numbers) in a look-and-fix loop, because this needs eyes on the picture; larger code goes to the counterpart.

## Refinements after validation (they win over the text above)
- Sitting clips are dropped. check.py gets a part `temple` at ?level=temple; the shell lane takes check.py over afterwards.
- temple.glb: at most 120k triangles and 1.3 MB; repeated steps and wall stones are instances. Sword, shade blade and mask come from kit.glb.
- The fall of each block is a function of story.lost, so a restored run shows the same edge.
- Marks lie at the level's own height; the low sweep is drawn as what it is (a low, wide ring that comes at you) with its own colour and shape, never only by colour. The cloth's floor may be null over a hole.
- The fire must read without glow (lowest tier): shape and value first, bloom second. Distant fires and their reflections are emissive cards.
- The test that compares GLB and level probes the seams, both lips of the hole, the treads, the open and the shut gate, not random points.
- Steering stays with the player until the last blow.
- Assert in check.py that the dash avoids the slam and the jump the sweep in the real browser.
