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
import { GATES, ISLAND, islandHeight, layout } from './layout.js';
import { byPiece, instances, kitGeometry } from './place.js';
import { camera } from './camera.js';
import { mood } from './mood.js';

export const files = ['temple', 'raider'];
export const foes = { shade: 2, shadow: 1 };
// The temple's four lights, in the order they die: the left tower, the right tower, the dome, the door.
const LIGHTS = [[38, 63.6, -158, 7, 120], [66, 63.6, -158, 7, 120], [52, 61.6, -168, 10, 160], [52, 33.6, -152.4, 6, 12]];
// Warm pools: the nearest fires light the stone round them, so the climb is warm pools and cold stretches.
const LAMPS = 8;
const LAMP = /* glsl */`
vec3 lamp = vec3(0.);
for (int i = 0; i < ${LAMPS}; i++) {
  vec3 to = uLamps[i].xyz - vAt; float far = length(to);
  float reach = max(1. - far / 9., 0.);
  lamp += vec3(2.1, .92, .34) * uLamps[i].w * reach * reach * clamp((dot(n, to / max(far, .01)) + .35) / 1.35, 0., 1.);
}
outgoingLight += (diffuseColor.rgb + .03) * lamp * ao;`;
// Rain, sea and the sky's reflection on stone that faces up: wet, it catches the cold light, every flash and the fires.
const WET = /* glsl */`
float wet = smoothstep(.55, .95, n.y) * (.55 + .45 * vnoise(vAt.xz * .8));
vec3 sky = skyColor(normalize(reflect(-v, n) + vec3(0., .05, 0.)));
outgoingLight += (sky + lamp * .08) * wet * (.10 + .55 * pow(1. - max(dot(n, v), 0.), 4.)) * ao;`;
const LIT = { head: `uniform vec4 uLamps[${LAMPS}];\n`, after: LAMP + WET };
export const PIECES = ['court', 'doorcourt', 'front', 'tower_left', 'tower_right', 'dome', 'lip_south', 'lip_north', 'island'];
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
  const lamps = { uLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) } };
  const rock = stone({ tint: NIGHT, moss: 0, key: 'temple', ...LIT, uniforms: lamps });
  // Cliff: darker than the cut stone, its strata in bands, the flat tops pale and wet, the cracks deep.
  const cliff = stone({ tint: 0x58607a, moss: 0, key: 'temple-rock', ...LIT, uniforms: lamps,
    albedo: 'diffuseColor.rgb *= mix(.5, 1.25, smoothstep(.45, .9, n.y)) * (.8 + .35 * vnoise(vec2(vAt.y * 2.6, vAt.x * .08 + vAt.z * .08))); ao *= mix(.55, 1., smoothstep(.2, .7, vStone.r));' });
  // The island far below: dark land that stands against the sea's shine.
  const far = stone({ tint: 0x343a4c, moss: 0, key: 'temple-island', ...LIT, uniforms: lamps });
  const lost = new Array(METRES).fill(1e9), uniforms = { uLost: { value: lost }, uTick: { value: 0 }, ...lamps };
  const falling = stone({ tint: NIGHT, moss: 0, key: 'temple-crumble', ...LIT, vertexHead: CRUMBLE_HEAD, vertex: CRUMBLE, uniforms });

  for (const name of PIECES) {
    const mesh = parts[name], land = name === 'island';
    mesh.material = land ? far : rock;
    mesh.castShadow = !land;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const placed = layout();
  // On the island each beacon burns in a great stone bowl.
  placed.braziers.push(...ISLAND.map(([x, z, y]) => ({ piece: 'k_brazier', x, y: SEA + y - .3, z, sx: 3.2, sy: 1.4, sz: 3.2, yaw: 0, tilt: 0 })));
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


  // Fires: braziers, the island's four with their reflections, the smoke of each that dies.
  const flames = [
    ...placed.braziers.slice(0, -ISLAND.length).map(b => ({ x: b.x, y: b.y + 1.12, z: b.z, size: .9 })),
    ...ISLAND.map(([x, z, y]) => ({ x, y: SEA + y + 1.4, z, size: 5.5 })),
    ...ISLAND.map(([x, z]) => {
      // On the water just off the shore, between the fire and the terrace where the eye is.
      const d = Math.hypot(25 - x, -135 - z);
      let k = 0;
      while (k < d && islandHeight(x + (25 - x) / d * k, z + (-135 - z) / d * k) > -1.5) k += 2;
      return { x: x + (25 - x) / d * (k + 6), y: SEA + .15, z: z + (-135 - z) / d * (k + 6), size: 7, kind: 1 };
    }),
    ...ISLAND.map(([x, z, y]) => ({ x, y: SEA + y + 5, z, size: 16, kind: 2, life: 0 })),
    ...ISLAND.map(([x, z, y]) => ({ x, y: SEA + y + .6, z, size: 60, kind: 3 }))
  ];
  // Smoke that rises off the Shadow's hem and gathers before it stands up; it follows the body.
  const hemAt = flames.length;
  for (let i = 0; i < 4; i++) flames.push({ x: 0, y: -100, z: 0, size: 5 + i * .8, kind: 2, life: 0, pale: 2.2 });
  // The wall of smoke that shuts the door court once the Shadow is up.
  const smokeAt = flames.length;
  for (let i = 0; i < 4; i++) flames.push({ x: GATES.smoke.x + (i % 2) * .3, y: land.height(GATES.smoke.x, GATES.smoke.z) - .6, z: GATES.smoke.z - 2.7 + i * 1.8, size: 3.2, kind: 2, life: 0 });
  const fires = makeFires(flames), first = placed.braziers.length - ISLAND.length, island = ISLAND.length;
  // The open door: a deep warm glow behind the frames, the one light the whole climb looks up to.
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 8.3).translate(0, 4.15, 0), new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 1 }, uTime: kit.shared.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 vUv; uniform float uPower; uniform float uTime; void main() { float k = (1. - vUv.y * .55) * smoothstep(0., .25, vUv.x) * smoothstep(1., .75, vUv.x) * (.92 + .08 * sin(uTime * 2.3)); gl_FragColor = vec4(vec3(1.5, .62, .18) * k * uPower, 1.); }'
  }));
  portal.position.set(52, 33.5, -156.1);
  group.add(portal);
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
  // The slab sinks while the sim says 'opening' (it blocks until then), and is gone once 'open': a function of the run.
  const sinking = (run, mix = 0) => {
    const state = run.gates.court;
    return state === 'open' ? 1 : state === 'opening' ? Math.min(1, (run.gateTick.court + mix) / run.tuning.temple.fight.sink) : 0;
  };
  group.add(fires.mesh);
  const beams = LIGHTS.map(([x, y, z, width, tall]) => {
    const beam = makeShaft(0xffb060, width, tall, .5);
    beam.mesh.position.set(x, y, z);
    beam.uniforms.uPower.value = 2;
    group.add(beam.mesh);
    return beam;
  });

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), toon({ key: 'temple-sea', color: 0x0b1c28,
    // The sea far below takes the sky: a faint shine that the dark land stands against.
    after: 'outgoingLight = outgoingLight * .6 + skyColor(normalize(reflect(-v, vec3(0., 1., 0.)) + vec3(0., .02, 0.))) * (.8 + 1.2 * pow(1. - max(v.y, 0.), 3.)) + uStormColor * uStorm * .15;\n// Far out it is the sky at the horizon, so the sea has no edge.\nvec3 way = vAt - cameraPosition; outgoingLight = mix(outgoingLight, skyColor(normalize(vec3(way.x, 0., way.z))), smoothstep(300., 1200., length(way.xz)));' }));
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
  const hemMatrix = new THREE.Matrix4(), isShadow = e => e.type === 'shadow';
  const sources = [...placed.braziers.slice(0, -ISLAND.length).map(b => ({ x: b.x, y: b.y + 1.5, z: b.z, power: 1 })), { x: 52, y: 36, z: -151, power: 1.6, door: true }];
  const order = new Int8Array(sources.length);
  let hx = 0, hz = 0;
  const away = i => (sources[i].x - hx) ** 2 + (sources[i].z - hz) ** 2;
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
      sunk = sinking(run);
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
      sunk = sinking(run, frame.mix);
      slab.position.set(court.x, land.height(court.x, court.z) + court.tall * (1 - sunk * sunk) - .02, court.z);
      slab.visible = sunk < 1;
      smoke = run.gates.smoke === 'shut' ? Math.min(1, smoke + frame.real / 1.2) : Math.max(0, smoke - frame.real);
      const wall = fires.values[smokeAt] !== smoke;
      for (let i = 0; i < 4; i++) fires.values[smokeAt + i] = smoke;
      portal.material.uniforms.uPower.value = lights[3];
      let moved = false;
      const body = run.enemies.find(isShadow);
      const rising = body ? (body.state === 'wake' ? 1.4 - .9 * Math.min(1, body.stateTick / body.stateTicks) : .5) : 0;
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + frame.time * .3, was = fires.values[hemAt + i];
        fires.values[hemAt + i] = rising;
        if (body) fires.mesh.setMatrixAt(hemAt + i, hemMatrix.makeTranslation(body.x + Math.cos(a) * 1.3, land.height(body.x, body.z) - .4, body.z + Math.sin(a) * 1.3));
        if (was !== rising) moved = true;
      }
      if (body) fires.mesh.instanceMatrix.needsUpdate = true;
      uniforms.uTick.value = run.tick + (frame.mix ?? 1);
      parts.lip_south.visible = !(lost[METRES - 1] < uniforms.uTick.value - 40);   // the near lip goes with the last metre
      const { story } = run, dt = frame.real, life = fires.values;
      // A dying fire sinks in a second and a half and leaves smoke for a few more.
      moved ||= wall;
      for (let i = 0; i < island; i++) {
        moved ||= life[first + i] !== burn[i] || burn[i] > 0 && burn[i] < 1;
        const want = story.fires?.[i] ?? 1;
        burn[i] = want ? 1 : Math.max(0, burn[i] - dt / 1.5);
        life[first + i] = burn[i];
        life[first + island + i] = burn[i];
        life[first + island * 3 + i] = burn[i];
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
      // The nearest fires to the hero light the stone; the door always glows on its court.
      hx = run.hero.x;
      hz = run.hero.z;
      // Insertion sort by hand: a comparator sort makes garbage every frame.
      for (let i = 0; i < sources.length; i++) {
        let j = i;
        for (; j > 0 && away(order[j - 1]) > away(i); j--) order[j] = order[j - 1];
        order[j] = i;
      }
      for (let i = 0; i < LAMPS; i++) {
        const s = sources[order[i]], flicker = .85 + .15 * Math.sin(frame.time * (7 + i) + i * 1.7) * Math.sin(frame.time * 3.1 + i);
        lamps.uLamps.value[i].set(s.x, s.y, s.z, s.power * flicker * (s.door ? lights[3] : 1));
      }
    }
  };
}
