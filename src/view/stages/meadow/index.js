import * as THREE from 'three';
import { createRun, step } from '../../../sim.js';
import { makeWarden } from '../../foes.js';
import { makeSky } from '../../sky.js';
import { AREA, FLOOR, PLACES, ground, makeWorldTexture, paintGrass } from './land.js';
import { makeFlowers, makeGrass, makeGround, makeRandom, makeTrees } from './grass.js';
import { makeRuins, mergeStoneMeshes } from './ruins.js';
import { makeFarIslands, makeSea } from './sky.js';
import { makeMeadowEffects } from './effects.js';
import { camera } from './camera.js';
import { mood } from './mood.js';
import { makeShore } from './shore.js';

export const files = ['ruins', 'raider'];
// The pause between waves outlasts the corpses, and the court clears the field.
export const foes = { blob: 3, raider: 1, tusker: 1, warden: 1 };
const warden = enemy => enemy.type === 'warden';

function makeStatue(stones) {
  const statue = makeWarden(stones);
  const asleep = { state: 'wake', stateTick: 0, stateTicks: 1e9, x: 0, z: 0, px: 0, pz: 0 };
  statue.update(asleep, 0, 0);
  const chest = statue.group.getObjectByName('w_chest').parent, hips = chest.parent;
  const upper = [], lower = [], skin = statue.materials[0];
  hips.traverse(mesh => { if (mesh.material === skin) lower.push(mesh); });
  chest.traverse(mesh => { if (mesh.material === skin) upper.push(mesh); });
  // The sleeping pose only moves its hips and chest; keep both joints.
  mergeStoneMeshes(lower.filter(mesh => !upper.includes(mesh)), hips);
  mergeStoneMeshes(upper, chest);
  return { group: statue.group, update: dt => statue.update(asleep, dt, 0) };
}

function picture(name, ticks, at, to, lens = 48) {
  const run = createRun({ seed: 7, step: name });
  for (let i = 0; i < ticks; i++) step(run, { x: 0, z: 0 });
  return { run, at, to, lens };
}

export async function build(kit, { ruins: file }, breathe) {
  const { shared, renderer, toon, effects } = kit;
  const group = new THREE.Group(), landscape = await makeWorldTexture(breathe);
  const { texture, heights, grassAt } = landscape;
  shared.uWorld.value = texture;
  shared.uArea.value.set(AREA.x0, AREA.z0, AREA.w, AREA.d);
  const stones = {};
  file.scene.traverse(o => { if (o.isMesh) stones[o.name] = o; });
  const tone = paintGrass(renderer);
  await breathe();
  const ruins = makeRuins(stones), grass = await makeGrass(landscape, tone.texture, makeRandom(1), breathe, kit.phone);
  const floor = await makeGround(heights, grass.uCut, breathe, kit.phone);
  const flowers = await makeFlowers(grassAt, grass.uCut, makeRandom(1946315554), breathe), trees = await makeTrees(makeRandom(1595498329), breathe);
  const islands = await makeFarIslands(toon, breathe, kit.phone), sea = makeSea(), sky = makeSky(renderer, mood, kit.phone);
  const light = makeMeadowEffects(kit, ruins), statue = makeStatue(stones), shore = makeShore(kit);
  statue.group.position.set(PLACES.statue.x, FLOOR, PLACES.statue.z);
  group.add(floor.group, grass.group, flowers, trees, ruins.group, statue.group, sky.dome, sea, islands, light.group, shore.group);
  group.updateMatrixWorld(true);
  for (const root of [floor.group, grass.group, flowers, trees, sky.dome, sea, islands]) {
    root.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; });
  }

  const frustum = new THREE.Frustum(), project = new THREE.Matrix4();
  const push = grass.uniforms.uPush.value, sweep = grass.uniforms.uSwipe.value;
  let swipe = 0;
  const views = [
    picture('grass', 5, [-15.4, 11, 94.2], [5, 12.2, -60], 44),
    picture('grass', 5, [4, 9.5, 66], [3, 4, 30]),
    picture('court', 260, [0, 8, -12.5], [0, 1.6, -27], 52),
    picture('warden', 300, [-6, 6, -15], [1, 2.5, -30], 50)
  ];
  return {
    name: 'meadow', group, mood, camera, views, ground, lampAt: ruins.lampAt, fade: ruins.fade, shore,
    lift: (x, z) => z < 3 ? .07 : .12,
    markDepth: (x, z) => z < 3,
    reset(run, fresh) { if (fresh) grass.regrow(); light.reset(); shore.reset(); },
    dispose() { texture.dispose(); tone.dispose(); sky.dispose(); },
    event(e, run, calm) {
      light.event(e, run, calm);
      if (e.type !== 'swing') return;
      e.cut = e.z > 3 && grassAt(e.x + e.fx, e.z + e.fz) > .4;          // the sound of it
      effects.leaves(grass.cut(e.x, e.z, e.fx, e.fz, e.reach + .1, e.half, grassAt), e.fx, e.fz);
      swipe = 1;
      sweep.set(e.x, e.z, 1.6, e.index === 1 ? -1 : 1);
    },
    update(run, frame) {
      const { time, dt, calm, camera, hero, tall } = frame;
      ruins.update(run, time, dt, calm);
      statue.group.visible = run.stepName !== 'end' && run.stepName !== 'warden' && !run.enemies.some(warden);
      if (statue.group.visible) statue.update(dt);
      light.update(run, frame);

      // The hero and the nearest few bend the grass.
      push[0].set(hero.x, hero.z, run.hero.state === 'dash' ? 1.5 : 1.05, 1);
      let i = 1;
      for (const e of run.enemies) {
        if (e.state !== 'dead' && e.z > 3) push[i++].set(e.x, e.z, e.radius + .75, 1);
        if (i === push.length) break;
      }
      for (; i < push.length; i++) push[i].set(0, 0, .01, 0);
      swipe = Math.max(0, swipe - dt * 3.4);
      sweep.z = 1.4 + (1 - swipe) * 2.2;
      sweep.w = (Math.sign(sweep.w) || 1) * Math.max(swipe * swipe * 1.5, 1e-4);
      project.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(project);
      floor.update(frustum);
      grass.update(camera, frame.tier, tall, frustum, frame.detail);
    }
  };
}
