// The night temple of the prologue: stairs that crumble behind you, a court, a terrace over the sea, the door and the Shadow.
import * as THREE from 'three';
import { createRun, step } from '../../../sim.js';
import { ground as land, SEA, STAIRS } from '../../../levels/temple/land.js';
import { makeSky } from '../../sky.js';
import { makeShaft } from '../../effects.js';
import { air } from '../../mood.js';
import { makeFires } from './fire.js';
import { makeStorm } from './storm.js';
import { makeShots } from './shots.js';
import { GATES, ISLAND, layout } from './layout.js';
import { byPiece, instances, kitGeometry } from './place.js';
import { camera } from './camera.js';
import { mood } from './mood.js';

export const files = ['temple', 'raider'];
export const foes = { shade: 2, shadow: 1 };
// The temple's four lights, in the order they die: the left tower, the right tower, the dome, the door.
const LIGHTS = [[38, 63.6, -158, 7, 120], [66, 63.6, -158, 7, 120], [52, 61.6, -168, 10, 160], [52, 33.6, -152.4, 6, 12]];
// Rain, sea and the sky's reflection on stone that faces up: wet, it catches the cold light and every flash.
const WET = /* glsl */`
float wet = smoothstep(.55, .95, n.y) * (.55 + .45 * vnoise(vAt.xz * .8));
vec3 sky = skyColor(normalize(reflect(-v, n) + vec3(0., .05, 0.)));
outgoingLight += sky * wet * (.10 + .55 * pow(1. - max(dot(n, v), 0.), 4.)) * ao;`;
export const PIECES = ['court', 'doorcourt', 'front', 'tower_left', 'tower_right', 'dome', 'lip_south', 'lip_north'];
const METRES = STAIRS.south - STAIRS.lip;
const NIGHT = 0x9aa3b8;                                 // the stone's own colour under a cold night

function picture(name, ticks, at, to, lens = 48) {
  const run = createRun({ seed: 7, level: 'temple', step: name });
  for (let i = 0; i < ticks; i++) step(run, { x: 0, z: 0 });
  return { run, at, to, lens };
}


// Each block of flight 2 drops from the tick its metre was lost: a function of story.lost alone, so a restored run looks the same.
const CRUMBLE_HEAD = `attribute float aMetre; attribute float aSeed; uniform float uLost[${METRES}]; uniform float uTick;\n`;
const CRUMBLE = /* glsl */`
float lostAt = uLost[int(aMetre)], fallen = max(0., uTick - lostAt - aSeed * 14.) / 60.;
if (fallen > 0.) {
  float spin = fallen * (1.4 + aSeed * 2.2);
  transformed.yz = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * transformed.yz;
  transformed.x += (aSeed - .5) * fallen * 2.;
  transformed.y -= 4.9 * fallen * fallen + fallen * .6;
  if (fallen > 2.6) transformed *= 0.;
}`;

export async function build(kit, { temple: file }, breathe) {
  const { renderer, stone, toon } = kit;
  const group = new THREE.Group(), parts = {};
  file.scene.traverse(o => { if (o.isMesh) parts[o.name] = o; });
  const shapes = {};
  const shape = name => shapes[name] ??= kitGeometry(parts[name]);
  const rock = stone({ tint: NIGHT, moss: 0, key: 'temple', after: WET });
  const cliff = stone({ tint: 0x6a7390, moss: 0, key: 'temple-rock', after: WET });
  const lost = new Array(METRES).fill(1e9), uniforms = { uLost: { value: lost }, uTick: { value: 0 } };
  const falling = stone({ tint: NIGHT, moss: 0, key: 'temple-crumble', after: WET, vertexHead: CRUMBLE_HEAD, vertex: CRUMBLE, uniforms });

  for (const name of PIECES) {
    const mesh = parts[name];
    mesh.material = rock;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const placed = layout();
  for (const list of [placed.steps, placed.flags, placed.walls, placed.copes, placed.rocks, placed.braziers, placed.posts]) {
    for (const [piece, stones] of Object.entries(byPiece(list))) // Floors and the mountain's rocks take shadows but cast none: the shadow pass stays small on a phone.
    group.add(instances(shape(piece), list === placed.rocks ? cliff : rock, stones, list !== placed.rocks && list !== placed.flags));
    await breathe();
  }
  for (const [piece, stones] of Object.entries(byPiece(placed.crumbling))) {
    const geometry = shape(piece).clone();
    geometry.setAttribute('aMetre', new THREE.InstancedBufferAttribute(new Float32Array(stones.map(s => s.metre)), 1));
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(stones.map((s, i) => (i * .618) % 1)), 1));
    const mesh = instances(geometry, falling, stones, false);
    mesh.frustumCulled = false;                          // the blocks leave their bounds as they fall
    group.add(mesh);
  }
  await breathe();

  // Far island: the kit's rocks, very large and low.
  const far = [];
  ISLAND.forEach(([x, z, y], i) => {
    for (let k = 0; k < 5; k++) {
      const a = k * 2.4 + i, r = 18 + k * 9;
      far.push({ piece: `k_rock${(i + k) % 3}`, x: x + Math.cos(a) * r, y: SEA + y * (.4 + .12 * k) - 4, z: z + Math.sin(a) * r, sx: 30 + k * 6, sy: y * (.95 - k * .12), sz: 26 + k * 5, yaw: a, tilt: 0 });
    }
  });
  for (const [piece, stones] of Object.entries(byPiece(far))) group.add(instances(shape(piece), cliff, stones, false));

  // Fires: braziers, the island's four with their reflections, the smoke of each that dies.
  const flames = [
    ...placed.braziers.map(b => ({ x: b.x, y: b.y + 1.12, z: b.z, size: .9 })),
    ...ISLAND.map(([x, z, y]) => ({ x, y: SEA + y, z, size: 13 })),
    ...ISLAND.map(([x, z]) => {
      // On open water between the island's shore and the terrace, where the eye is.
      const d = Math.hypot(25 - x, -135 - z);
      return { x: x + (25 - x) / d * 62, y: SEA + .15, z: z + (-135 - z) / d * 62, size: 13, kind: 1 };
    }),
    ...ISLAND.map(([x, z, y]) => ({ x, y: SEA + y + 8, z, size: 26, kind: 2, life: 0 }))
  ];
  // The wall of smoke that shuts the door court once the Shadow is up.
  const smokeAt = flames.length;
  for (let i = 0; i < 4; i++) flames.push({ x: GATES.smoke.x + (i % 2) * .3, y: land.height(GATES.smoke.x, GATES.smoke.z) - .6, z: GATES.smoke.z - 2.7 + i * 1.8, size: 3.2, kind: 2, life: 0 });
  const fires = makeFires(flames), first = placed.braziers.length, island = ISLAND.length;
  // Under the hole a deep dark, so the gap reads as a drop and not as a seam in the floor.
  const void_ = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 3.2), toon({ key: 'temple-void', color: 0x010103, after: 'outgoingLight = vec3(.004, .004, .008);' }));
  void_.rotation.x = -Math.PI / 2;
  void_.position.set(0, 26 - 3.2, (STAIRS.lip + STAIRS.north) / 2);
  group.add(void_);
  // The court gate: a carved slab that sinks into the floor when the fight is won.
  const { court } = GATES, slab = new THREE.Mesh(shape('k_flag1'), rock);
  slab.scale.set(court.hx * 2, court.tall / .3, court.hz * 2);
  slab.castShadow = slab.receiveShadow = true;
  let sunk = 1, smoke = 0;
  group.add(fires.mesh);
  const beams = LIGHTS.map(([x, y, z, width, tall]) => {
    const beam = makeShaft(0xffb060, width, tall, .5);
    beam.mesh.position.set(x, y, z);
    beam.uniforms.uPower.value = 2;
    group.add(beam.mesh);
    return beam;
  });

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), toon({ key: 'temple-sea', color: 0x0b1c28 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA;
  group.add(sea);
  const sky = makeSky(renderer, mood, kit.phone);
  group.add(sky.dome);
  group.updateMatrixWorld(true);
  group.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; });
  const storm = makeStorm(kit.cue);
  group.add(storm.group, slab);                         // these two move, so they keep their own matrices
  // The mood as built, so that each dead fire can take one step colder from it.
  const base = Object.fromEntries(['sunlight', 'skylight', 'horizonSun', 'middleSun'].map(key => ['u' + key[0].toUpperCase() + key.slice(1), new THREE.Vector3(...mood[key])]));
  const colder = new THREE.Vector3();
  let cold = 0, coldShown = -1;
  const burn = new Float32Array(island), lights = new Float32Array(LIGHTS.length);

  let shown = null, count = 0;
  function readLost(run) {
    const list = run.story?.lost ?? [];
    if (list.length === count && run === shown) return;
    shown = run;
    count = list.length;
    lost.fill(1e9);
    for (let i = 0; i < list.length && i < METRES; i++) lost[i] = list[i];
  }

  const shot = makeShots();
  const views = [
    picture('climb', 5, [0, 4, 12], [0, 20, -60], 48),
    picture('terrace', 5, [4, 36, -132], [30, 33, -138], 48),
    picture('shadow', 120, [44, 37, -130], [52, 38, -146], 50)
  ];
  return {
    name: 'temple', group, mood, camera, views, reach: 40, shot, sea: SEA, floor: land.height,
    ground: (x, z) => shown && land.hole(x, z, shown) ? null : land.height(x, z),
    reset(run) {
      shot.reset();
      shown = null;
      sunk = run.gates.court === 'open' ? 1 : 0;
      smoke = run.gates.smoke === 'shut' ? 1 : 0;
      readLost(run);
      for (let i = 0; i < island; i++) burn[i] = run.story?.fires?.[i] ?? 1;
      for (let i = 0; i < lights.length; i++) lights[i] = run.story?.lights?.[i] ?? 1;
      coldShown = -1;
    },
    dispose() { sky.dispose(); },                     // view.js frees every geometry and material under group
    event() {},
    update(run, frame) {
      readLost(run);
      sunk = run.gates.court === 'open' ? Math.min(1, sunk + frame.real / 1.6) : 0;
      slab.position.set(court.x, land.height(court.x, court.z) + court.tall * (1 - sunk * sunk) - .02, court.z);
      slab.visible = sunk < 1;
      smoke = run.gates.smoke === 'shut' ? Math.min(1, smoke + frame.real / 1.2) : Math.max(0, smoke - frame.real);
      const wall = fires.values[smokeAt] !== smoke;
      for (let i = 0; i < 4; i++) fires.values[smokeAt + i] = smoke;
      uniforms.uTick.value = run.tick + (frame.mix ?? 1);
      parts.lip_south.visible = !(lost[METRES - 1] < uniforms.uTick.value - 40);   // the near lip goes with the last metre
      const { story } = run, dt = frame.real, life = fires.values;
      // A dying fire sinks in a second and a half and leaves smoke for a few more.
      let moved = wall;
      for (let i = 0; i < island; i++) {
        moved ||= life[first + i] !== burn[i] || burn[i] > 0 && burn[i] < 1;
        const want = story.fires?.[i] ?? 1;
        burn[i] = want ? 1 : Math.max(0, burn[i] - dt / 1.5);
        life[first + i] = burn[i];
        life[first + island + i] = burn[i];
        life[first + island * 2 + i] = want ? 0 : Math.min(1, burn[i] * 3) * .4 + Math.max(0, 1 - Math.abs(1 - burn[i] - .3) * 1.3) * .8;
      }
      if (moved) fires.changed();
      for (let i = 0; i < lights.length; i++) {
        lights[i] = story.lights?.[i] ? 1 : Math.max(0, lights[i] - dt / .6);
        beams[i].uniforms.uPower.value = 2 * lights[i] * lights[i];
      }
      cold = 0;
      for (const fire of story.fires) if (!fire) cold++;
      if (cold !== coldShown) {
        coldShown = cold;
        const k = 1 - cold * .07;
        // Each one takes some light and some warmth: the blue stays, the rest goes.
        for (const key in base) air[key].value.copy(base[key]).multiplyScalar(k).multiply(colder.set(1 - cold * .05, 1 - cold * .03, 1));
      }
      storm.update(frame, frame.calm, frame.camera);
    }
  };
}
