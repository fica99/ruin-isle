// The stones that Blender built: where they stand, how doors, mirrors and chests move, and the light that runs through them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, smoothstep } from '../../../geometry.js';
import { FLOOR, PLACES, COLLIDERS, height } from './land.js';
import { stone, toon } from '../../light.js';

const ease = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-rate * dt));
const GATES = ['front', 'court', 'far'], MIRRORS = ['A', 'B'];
export const BEAM_Y = FLOOR + 1.15;

export function mergeStoneMeshes(meshes, parent) {
  parent.updateWorldMatrix(true, true);
  const inverse = parent.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3(), v = new THREE.Vector3();
  const pieces = meshes.map(mesh => {
    matrix.multiplyMatrices(inverse, mesh.matrixWorld);
    normalMatrix.getNormalMatrix(matrix);
    const source = mesh.geometry, geometry = new THREE.BufferGeometry();
    const { position, normal, color } = source.attributes;
    const positions = new Float32Array(position.count * 3), normals = new Float32Array(normal.count * 3);
    // Decode GLB positions before applying their scale and sharing a space.
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(positions, i * 3);
      v.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix).toArray(normals, i * 3);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', color);
    geometry.setIndex(source.index);
    return geometry;
  });
  const merged = new THREE.Mesh(mergeGeometries(pieces), meshes[0].material);
  merged.castShadow = meshes[0].castShadow;
  merged.receiveShadow = meshes[0].receiveShadow;
  for (const mesh of meshes) mesh.removeFromParent();
  parent.add(merged);
}

export function makeRuins(parts) {
  const group = new THREE.Group();
  const glow = { court: { value: 0 }, front: { value: 0 }, far: { value: 0 }, gate: { value: 0 }, source: { value: 1 }, A: { value: 0 }, B: { value: 0 }, chest: { value: .5 }, big: { value: .5 }, sign: { value: 0 } };
  const plain = stone();
  const take = (name, material = plain) => {
    const mesh = parts[name].clone();
    mesh.material = material;
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  // A holder puts the part's own joint at the holder's origin.
  const held = (name, material) => {
    const holder = new THREE.Group(), mesh = take(name, material), o = mesh.userData.origin;
    mesh.position.sub(new THREE.Vector3(...o));
    holder.add(mesh);
    holder.userData.home = new THREE.Vector3(...o);
    holder.position.copy(holder.userData.home);
    group.add(holder);
    return holder;
  };
  const floor = take('floor', stone({ carve: glow.court, moss: .22 }));
  floor.castShadow = false;
  group.add(take('ruin', stone({ carve: glow.sign })), floor, take('rubble'));
  const pillars = [0, 1, 2, 3].map(i => {
    const material = stone({ carve: glow.court, fade: true });
    const holder = held(`pillar${i}`, material);
    return { holder, material, x: holder.position.x, z: holder.position.z, fade: 1 };
  });
  const doors = { front: held('door_front', stone({ carve: glow.front, moss: .6 })), court: held('door_court', stone({ carve: glow.gate, moss: .5, fade: true })), far: held('door_far', stone({ carve: glow.far, moss: .6 })) };
  const sink = { front: 4.75, court: 3.4, far: 5.7 };

  // Source, mirrors, chests stand on the land as it is there.
  const put = (name, place, y, material) => {
    const mesh = take(name, material), holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set(place.x, y, place.z);
    group.add(holder);
    return holder;
  };
  const light = (strength, from = 0xffb347) => toon({
    key: 'light', color: from, uniforms: { uStrength: strength }, head: 'uniform float uStrength;\n',
    after: 'float core = pow(max(dot(n, v), 0.), 1.5); outgoingLight = mix(vec3(.16, .13, .13) + outgoingLight * .10, diffuseColor.rgb * (1.1 + core * 2.4) + vec3(.5, .4, .25) * core, uStrength);'
  });
  const sourceY = height(PLACES.source.x, PLACES.source.z);
  put('source', PLACES.source, Math.min(sourceY, BEAM_Y - 1.0), stone({ carve: glow.source }));
  const crystal = put('crystal', PLACES.source, BEAM_Y, light(glow.source, 0xffc25e));
  const mirrors = {};
  for (const [name, place] of [['A', PLACES.mirrorA], ['B', PLACES.mirrorB]]) {
    put('mirror_base', place, Math.min(height(place.x, place.z), BEAM_Y - .95), stone({ carve: glow[name] }));
    const head = put('mirror_head', place, BEAM_Y, stone({ carve: glow[name], moss: .35 }));
    const face = take('mirror_face', toon({
      key: 'mirror', color: 0xcfe6e4, uniforms: { uFed: glow[name] }, head: 'uniform float uFed;\n',
      after: /* glsl */`vec3 bounce = reflect(-v, n); float stripe = smoothstep(.42, .5, fract((bounce.x + bounce.y * .7) * 1.6)) * smoothstep(.62, .54, fract((bounce.x + bounce.y * .7) * 1.6));
outgoingLight = skyColor(normalize(bounce + vec3(0., .25, 0.))) * .85 + vec3(.10, .16, .17) + stripe * .55 + vec3(1.7, 1.05, .4) * uFed * .55;`
    }));
    head.add(face);
    mirrors[name] = { head, angle: null, spin: 0 };
  }
  const chest = (name, place, k) => {
    const strength = glow[name === 'chest' ? 'chest' : 'big'], material = stone({ carve: strength, moss: .25, tint: 0xd9b28a });
    const base = put(`${name}_base`, place, FLOOR, material), hinge = new THREE.Group();
    hinge.position.set(0, .60 * k, -.40 * k);
    hinge.add(take(`${name}_lid`, material));
    base.add(hinge);
    base.rotation.y = 0;
    return { base, hinge, open: 0, rise: 1 };
  };
  const chests = { small: chest('chest', PLACES.chest, 1), big: chest('bigchest', PLACES.bigChest, 1.35) };

  // Stones of the meadow.
  let b = 0, m = 0;
  const menhirs = [], boulders = [], sign = stone({ carve: glow.sign }), rock = stone({ moss: .75 });
  for (const c of COLLIDERS) {
    const kind = c.name === 'boulder' ? `boulder${b++ % 2}` : c.name === 'menhir' ? `menhir${m++ % 2}` : null;
    if (!kind) continue;
    const holder = put(kind, c, height(c.x, c.z), c.name === 'menhir' ? sign : rock);
    holder.rotation.y = c.name === 'menhir' ? -.5 + m * .5 : c.x * 1.7;
    holder.scale.setScalar(c.r / (c.name === 'menhir' ? .85 : 1.35));
    (c.name === 'menhir' ? menhirs : boulders).push(holder);
  }
  for (const holders of [menhirs, boulders]) {
    mergeStoneMeshes(holders.map(h => h.children[0]), group);
    for (const holder of holders) holder.removeFromParent();
  }

  // The temple far away. Its own material: it must read as a shape in the air, its lights burn through.
  const temple = take('temple', stone({ moss: .5, tint: 0xfff0dc }));
  temple.castShadow = temple.receiveShadow = false;
  const hill = new THREE.Group();
  hill.add(temple);
  const lamps = [0, 1, 2].map(i => {
    const strength = { value: 0 }, lamp = take(`light${i}`, light(strength));
    lamp.castShadow = lamp.receiveShadow = false;
    hill.add(lamp);
    return { lamp, strength };
  });
  // The story has four fires, so the far temple has four lights: the three horns and the dome. The dome's light is a
  // copy of a horn's, set on the highest point near the temple's middle (the horns stand out at its sides).
  {
    const at = temple.geometry.attributes.position, box = new THREE.Box3().setFromBufferAttribute(at);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, near = (box.max.x - box.min.x) * .18;
    let top = box.min.y;
    for (let i = 0; i < at.count; i++) {
      if (Math.hypot(at.getX(i) - cx, at.getZ(i) - cz) < near) top = Math.max(top, at.getY(i));
    }
    temple.updateMatrix();
    const dome = new THREE.Vector3(cx, top, cz).applyMatrix4(temple.matrix);
    // Move a copy of the first horn's light so that its own middle sits on the dome.
    const first = lamps[0].lamp, strength = { value: 0 }, lamp = first.clone();
    lamp.material = light(strength);
    // Scale first, then move: the copy's own middle must end on the dome.
    lamp.scale.multiplyScalar(.85);
    lamp.updateMatrix();
    first.geometry.computeBoundingBox();
    const box0 = first.geometry.boundingBox, middle = box0.getCenter(new THREE.Vector3()).applyMatrix4(lamp.matrix);
    // It sits on the dome, not in it: lift it by its own half height.
    dome.y += (box0.max.y - box0.min.y) * lamp.scale.y * .55;
    lamp.position.add(dome.sub(middle));
    lamp.castShadow = lamp.receiveShadow = false;
    hill.add(lamp);
    lamps.push({ lamp, strength });
  }
  hill.position.set(PLACES.temple.x, PLACES.temple.y - 1.5, PLACES.temple.z);
  hill.rotation.y = .25;
  hill.scale.setScalar(1.12);
  group.add(hill);

  const moving = new Set([crystal, doors.front, doors.court, doors.far, mirrors.A.head, mirrors.B.head, chests.small.hinge, chests.big.hinge, chests.big.base]);
  group.updateMatrixWorld(true);
  group.traverse(o => { if (!moving.has(o)) o.matrixAutoUpdate = false; });
  let veil = 1;
  return {
    group,
    lampAt(i, out) { return lamps[i].lamp.getWorldPosition(out); },
    update(run, time, dt, still) {
      const fed = run.story.beam.fed;
      glow.A.value = ease(glow.A.value, fed.A ? 1 : 0, 10, dt);
      glow.B.value = ease(glow.B.value, fed.B ? 1 : 0, 10, dt);
      glow.front.value = ease(glow.front.value, run.story.solved ? 1 : .03, run.story.solved ? 3 : 8, dt);
      glow.sign.value = ease(glow.sign.value, run.story.solved ? .55 : .02, 1.4, dt);
      glow.gate.value = ease(glow.gate.value, run.stepName === 'court' || run.stepName === 'warden' ? .8 : 0, 3, dt);
      glow.court.value = ease(glow.court.value, run.stepName === 'end' ? .55 : run.story.chests.big !== 'hidden' ? .30 : run.stepName === 'court' ? .14 : .03, 1.6, dt);
      glow.far.value = ease(glow.far.value, run.stepName === 'end' ? 1.2 : .04, 2, dt);
      for (const name of GATES) {
        const state = run.gates[name], t = run.gateTick[name] / 60;
        // 1 = standing, 0 = sunk into the ground.
        let up = state === 'shut' ? 1 : 0;
        if (state === 'opening') up = 1 - smoothstep(.15, 1.75, t);
        else if (state === 'shut' && name === 'court') up = smoothstep(0, .42, t);
        else if (state === 'open' && name !== 'front') up = 1 - smoothstep(0, 1.8, t);
        const door = doors[name], moving = up > .001 && up < .999 && !still;
        door.position.y = door.userData.home.y - (1 - up) * sink[name];
        door.position.x = door.userData.home.x + (moving ? Math.sin(time * 61) * .018 : 0);
        door.visible = up > .002;
      }
      crystal.rotation.y = time * .5;
      crystal.position.y = BEAM_Y + Math.sin(time * 1.3) * .04;
      for (const name of MIRRORS) {
        const mirror = mirrors[name], goal = run.story.mirrors[name] * Math.PI / 4;
        if (mirror.angle === null) mirror.angle = goal;
        let d = (goal - mirror.angle) % (Math.PI * 2);
        if (d < -Math.PI) d += Math.PI * 2;
        if (d > Math.PI) d -= Math.PI * 2;
        // A stiff spring: the stone head overshoots a little and settles.
        mirror.spin += (d * 260 - mirror.spin * 19) * Math.min(dt, .033);
        mirror.angle += mirror.spin * Math.min(dt, .033);
        if (still) { mirror.angle = goal; mirror.spin = 0; }
        mirror.head.rotation.y = mirror.angle;
      }
      const { small, big } = chests;
      small.open = ease(small.open, run.story.chests.small === 'open' ? 1 : 0, 6, dt);
      big.open = ease(big.open, run.story.chests.big === 'open' || run.story.chests.big === 'gone' ? 1 : 0, 6, dt);
      big.rise = ease(big.rise, run.story.chests.big === 'hidden' || run.story.chests.big === 'gone' ? 0 : 1, 4, dt);
      small.hinge.rotation.x = -small.open * 1.95;
      big.hinge.rotation.x = -big.open * 1.95;
      big.base.position.y = FLOOR - (1 - big.rise) * 1.7;
      big.base.visible = big.rise > .01;
      glow.chest.value = .45 + small.open * .8;
      glow.big.value = .6 + big.open * .6;
      for (let i = 0; i < lamps.length; i++) {
        const { strength } = lamps[i];
        strength.value = ease(strength.value, run.stepName === 'end' && i === 0 ? 1 : 0, .9, dt);
      }
    },
    fade(camera, hero, dt) {
      const between = camera.z > -11.2 && hero.z < -11.2 && Math.abs(hero.x) < 6;
      veil = ease(veil, between ? 0 : 1, 14, dt);
      doors.court.children[0].material.userData.uniforms.uFade.value = veil > .985 ? 1 : veil;
      if (veil < .03) doors.court.visible = false;
      // A pillar between the eye and the hero turns to dust for a moment.
      for (const p of pillars) {
        const dx = hero.x - camera.x, dz = hero.z - camera.z, l2 = dx * dx + dz * dz || 1;
        const t = clamp(((p.x - camera.x) * dx + (p.z - camera.z) * dz) / l2, 0, 1);
        const gap = Math.hypot(camera.x + dx * t - p.x, camera.z + dz * t - p.z);
        p.fade = ease(p.fade, gap < 1.25 && t > .02 && t < .97 ? .28 : 1, 10, dt);
        p.material.userData.uniforms.uFade.value = p.fade > .985 ? 1 : p.fade;
      }
    }
  };
}
