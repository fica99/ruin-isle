// The night temple of the prologue. Grey blockout at true scale: the place is read from levels/temple/land.js.
import * as THREE from 'three';
import { createRun, step } from '../../../sim.js';
import { ground as land, SEA, SPOTS, STAIRS } from '../../../levels/temple/land.js';
import { makeSky } from '../../sky.js';
import { camera } from './camera.js';
import { mood } from './mood.js';

export const files = ['raider'];
export const foes = { shade: 2, shadow: 1 };

const RISE = .16;
// [z from, z to, y from, y to, half width]
const FLIGHTS = [[-10, -46, 0, 13, 3.6], [-56, -92, 13, 26, 3.6], [-108, -124, 26, 32, 3.6]];

function picture(name, ticks, at, to, lens = 48) {
  const run = createRun({ seed: 7, level: 'temple', step: name });
  for (let i = 0; i < ticks; i++) step(run, { x: 0, z: 0 });
  return { run, at, to, lens };
}

function makeStairs(stone) {
  const steps = [];
  for (const [z0, z1, y0, y1, half] of FLIGHTS) {
    const count = Math.round((y1 - y0) / RISE), run = (z1 - z0) / count;
    for (let i = 0; i < count; i++) steps.push({ z: z0 + run * (i + .5), y: y0 + RISE * (i + 1), depth: Math.abs(run), half, crumbles: z0 === STAIRS.south });
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stone, steps.length), m = new THREE.Matrix4();
  steps.forEach((s, i) => {
    // Each step reaches down to the one below: no light through the flight.
    const tall = RISE * 3 + 1;
    m.compose(new THREE.Vector3(0, s.y - tall / 2, s.z), new THREE.Quaternion(), new THREE.Vector3(s.half * 2, tall, s.depth + .02));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, steps };
}

function slab(stone, x0, x1, z0, z1, top, depth = 3) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, depth, z1 - z0), stone);
  mesh.position.set((x0 + x1) / 2, top - depth / 2, (z0 + z1) / 2);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function disc(stone, x, z, radius, top, depth = 3) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, 48), stone);
  mesh.position.set(x, top - depth / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export async function build(kit, _files, breathe) {
  const { renderer, toon } = kit;
  const group = new THREE.Group();
  const grey = toon({ key: 'temple-grey', color: 0x8a8f99 }), dark = toon({ key: 'temple-dark', color: 0x5a6070 });
  const { fight, terraceStart, terraceEnd, doorCourt, door } = SPOTS;
  const stairs = makeStairs(grey);
  group.add(stairs.mesh);
  group.add(
    slab(grey, -5.5, 5.5, -10, 10, 0),
    slab(grey, -4.6, 4.6, -56, -46, 13),
    slab(grey, -4.2, 4.2, -97, -92, 26),
    slab(grey, -4.2, 4.2, -108, -99.2, 26),
    slab(grey, -3.6, 3.6, -128, -124, 32),
    disc(grey, fight.x, fight.z, 10, 32),
    slab(grey, terraceStart.x - 2, terraceEnd.x + 4, terraceStart.z - 3.2, terraceStart.z + 3.2, 33.5, 4),
    disc(grey, doorCourt.x, doorCourt.z, 12, 33.5),
    slab(grey, door.x - 2.5, door.x + 2.5, -153, -148, 33.5)
  );
  await breathe();
  // The temple front with its door, two towers and a dome behind.
  const front = new THREE.Group();
  front.add(slab(dark, door.x - 16, door.x - 2.5, door.z - 2, door.z, 33.5 + 14, 14));
  front.add(slab(dark, door.x + 2.5, door.x + 16, door.z - 2, door.z, 33.5 + 14, 14));
  front.add(slab(dark, door.x - 2.5, door.x + 2.5, door.z - 2, door.z, 33.5 + 14, 6));
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.6, 30, 12), dark);
    tower.position.set(door.x + side * 13, 33.5 + 15, door.z - 5);
    front.add(tower);
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), dark);
  dome.position.set(door.x, 33.5 + 14, door.z - 12);
  front.add(dome);
  group.add(front);
  // The cliff under all of it, down to the sea.
  const rock = toon({ key: 'temple-rock', color: 0x3c4150 });
  group.add(slab(rock, -14, 70, -170, -125, 31.9, 40), slab(rock, -12, 12, -125, -100, 25.9, 34));
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), toon({ key: 'temple-sea', color: 0x0d2230 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA;
  group.add(sea);
  const sky = makeSky(renderer, mood, kit.phone);
  group.add(sky.dome);

  // Crumbling: every step of flight 2 that lies inside the lost part drops away.
  const fallen = stairs.steps.map(s => s.crumbles);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0), shown = [];
  for (let i = 0; i < stairs.steps.length; i++) { const a = new THREE.Matrix4(); stairs.mesh.getMatrixAt(i, a); shown.push(a); }
  let edge = null, shown_run = null;
  function crumble(run) {
    const at = run.story?.crumble ?? STAIRS.south;
    if (at === edge) return;
    edge = at;
    stairs.steps.forEach((s, i) => {
      if (!fallen[i]) return;
      stairs.mesh.setMatrixAt(i, s.z > at && s.z < STAIRS.south ? hidden : shown[i]);
    });
    stairs.mesh.instanceMatrix.needsUpdate = true;
  }

  const views = [
    picture('climb', 5, [0, 4, 12], [0, 20, -60], 48),
    picture('terrace', 5, [4, 36, -132], [30, 33, -138], 48),
    picture('shadow', 120, [44, 37, -130], [52, 38, -146], 50)
  ];
  return {
    name: 'temple', group, mood, camera, views,
    ground: (x, z) => shown_run && land.hole(x, z, shown_run) ? null : land.height(x, z),
    reset(run) { shown_run = run; edge = null; crumble(run); },
    dispose() { sky.dispose(); },
    event() {},
    update(run) { shown_run = run; crumble(run); }
  };
}
