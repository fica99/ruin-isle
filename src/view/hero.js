// The hero: a KayKit rig with our own proportions, a cape and a scarf that hang on real cloth, and a blade that leaves light.
import * as THREE from 'three';
import { stone, toon, shared } from './light.js';

const ease = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-rate * dt));
export const HERO_SCALE = .74;
const SIDES = ['l', 'r'], PROPORTIONS = { leg: .98, legs: 1.34, arm: .96, arms: 1.12, body: .86, tall: 1.06, head: .70 };

/** Longer legs, smaller head, narrower body: the toy becomes a traveller. Call after the mixer. */
export function shape(bones, s) {
  for (const side of SIDES) {
    bones[`upperleg${side}`].scale.set(s.leg, s.legs, s.leg);
    bones[`foot${side}`].scale.set(1 / s.leg, 1 / s.legs, 1 / s.leg);
    bones[`upperarm${side}`].scale.set(s.arm, s.arms, s.arm);
    bones[`hand${side}`].scale.set(1 / s.arm, 1 / s.arms, 1 / s.arm);
  }
  bones.spine.scale.set(s.body, s.tall, s.body);
  bones.head.scale.set(s.head / s.body, s.head / s.tall, s.head / s.body);
}

export function bonesOf(root) {
  const bones = {};
  root.traverse(o => { if (o.isBone) bones[o.name.replace(/[^a-z]/gi, '')] = o; });
  return bones;
}

/** Round shapes lose their facets: corners at one place share a normal unless the edge is sharp. */
export async function soften(geometry, breathe, sharp = .25) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, out = new Float32Array(p.count * 3), spots = new Map();
  for (let i = 0; i < p.count; i++) {
    if (i % 1024 === 0) await breathe();
    const x = Math.round(p.getX(i) * 2000), y = Math.round(p.getY(i) * 2000), z = Math.round(p.getZ(i) * 2000);
    let row = spots.get(x);
    if (!row) spots.set(x, row = new Map());
    let column = row.get(y);
    if (!column) row.set(y, column = new Map());
    let spot = column.get(z);
    if (!spot) column.set(z, spot = []);
    spot.push(i);
  }
  let groups = 0;
  for (const row of spots.values()) for (const column of row.values()) for (const spot of column.values()) {
    if (groups++ % 1024 === 0) await breathe();
    for (const i of spot) {
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      let x = 0, y = 0, z = 0;
      for (const j of spot) {
        const a = n.getX(j), b = n.getY(j), c = n.getZ(j);
        if (nx * a + ny * b + nz * c < sharp) continue;
        x += a; y += b; z += c;
      }
      const l = Math.hypot(x, y, z) || 1, k = i * 3;
      out[k] = x / l; out[k + 1] = y / l; out[k + 2] = z / l;
    }
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

/** A sheet or a ribbon of points held at one edge. Verlet, a few passes, a round body to lie on. */
class Cloth {
  constructor(columns, rows, gapX, gapY, material) {
    Object.assign(this, { columns, rows, gapX, gapY, flare: columns > 4 ? .85 : .3 });
    const n = columns * rows;
    this.at = new Float32Array(n * 3);
    this.was = new Float32Array(n * 3);
    this.pins = Array.from({ length: columns }, () => new THREE.Vector3());
    const geometry = new THREE.BufferGeometry(), index = [], uv = [];
    geometry.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
      uv.push(i / (columns - 1), j / (rows - 1));
      if (i && j) { const a = j * columns + i, b = a - columns; index.push(b - 1, a - 1, b, b, a - 1, a); }
    }
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.fresh = true;
  }
  step(dt, force, body, floor, carry) {
    const { at, was, columns, rows, pins } = this, n = columns * rows;
    if (this.fresh) {
      for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
        const k = (j * columns + i) * 3, p = pins[i];
        at[k] = was[k] = p.x; at[k + 1] = was[k + 1] = p.y - j * this.gapY; at[k + 2] = was[k + 2] = p.z;
      }
      this.fresh = false;
    }
    const h = Math.min(dt, .033), drag = Math.pow(.42, h);
    for (let k = columns * 3; k < n * 3; k += 3) {
      // Most of your own movement is simply taken along, the rest is drag.
      for (let a = 0; a < 3; a++) { const c = carry.getComponent(a) * .62; at[k + a] += c; was[k + a] += c; }
      const row = Math.floor(k / 3 / columns) / rows;
      for (let a = 0; a < 3; a++) {
        const now = at[k + a], v = (now - was[k + a]) * drag;
        was[k + a] = now;
        at[k + a] = now + v + force(a, row, k) * h * h;
      }
    }
    for (let i = 0; i < columns; i++) { at[i * 3] = pins[i].x; at[i * 3 + 1] = pins[i].y; at[i * 3 + 2] = pins[i].z; }
    const tie = (a, b, length) => {
      const dx = at[b] - at[a], dy = at[b + 1] - at[a + 1], dz = at[b + 2] - at[a + 2], d = Math.hypot(dx, dy, dz) || 1e-5;
      const push = (d - length) / d, fa = a < columns * 3 ? 0 : b < columns * 3 ? 1 : .5, fb = b < columns * 3 ? 0 : a < columns * 3 ? 1 : .5;
      at[a] += dx * push * fa; at[a + 1] += dy * push * fa; at[a + 2] += dz * push * fa;
      at[b] -= dx * push * fb; at[b + 1] -= dy * push * fb; at[b + 2] -= dz * push * fb;
    };
    for (let pass = 0; pass < 5; pass++) {
      for (let j = 1; j < rows; j++) for (let i = 0; i < columns; i++) {
        const k = (j * columns + i) * 3, wide = this.gapX * (1 + j / rows * this.flare);
        tie(k - columns * 3, k, this.gapY);
        if (i) tie(k - 3, k, wide);
        for (const [cx, cy, cz, r] of body) {
          const dx = at[k] - cx, dy = (at[k + 1] - cy) * .55, dz = at[k + 2] - cz, d = Math.hypot(dx, dy, dz);
          if (d < r && d > 1e-4) { at[k] += dx / d * (r - d); at[k + 1] += dy / d * (r - d); at[k + 2] += dz / d * (r - d); }
        }
        if (floor !== null && at[k + 1] < floor) at[k + 1] = floor;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

export async function makeHero(gltf, blade, ground, breathe) {
  const group = new THREE.Group(), model = gltf.scene, inner = new THREE.Group();
  const material = toon({ key: 'hero', map: null });
  const meshes = [], geometry = new Set(), originals = new Set();
  model.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    material.map ??= o.material.map;
    originals.add(o.material);
    geometry.add(o.geometry);
    o.material = material;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  }
  for (const g of geometry) await soften(g, breathe);
  for (const m of originals) m.dispose();
  inner.add(model);
  inner.scale.setScalar(HERO_SCALE);
  group.add(inner);
  const bones = bonesOf(model), flash = material.userData.uniforms.uFlash;

  const sword = blade.clone(), steel = stone({ moss: 0, carve: { value: 0 }, albedo: /* glsl */`
diffuseColor.rgb = vStone.b > .5 ? vec3(.80, .84, .82) : mix(vec3(.28, .17, .12), vec3(.86, .60, .26), vStone.g);
glow = vStone.b * vec3(1.15, .98, .58) * (.22 + uHot * 1.4);`, head: 'uniform float uHot;\n', uniforms: { uHot: { value: 0 } } });
  sword.material = steel;
  sword.castShadow = true;
  const hand = new THREE.Group();
  hand.add(sword);
  sword.position.sub(new THREE.Vector3(...sword.userData.origin));
  hand.scale.setScalar(1.18);
  hand.rotation.set(0, 0, 0);
  bones.handslotr.add(hand);

  const wool = /* glsl */`
float weave = vnoise(vUv2 * vec2(40., 60.)) * .12, hem = smoothstep(.885, .895, vUv2.y) * step(vUv2.y, .95) + smoothstep(.012, .006, abs(vUv2.y - .80 - .018 * abs(fract(vUv2.x * 9.) * 2. - 1.)));
diffuseColor.rgb *= .88 + weave + .10 * vUv2.y; diffuseColor.rgb = mix(diffuseColor.rgb, uHem, hem);
ao = mix(.62, 1., smoothstep(0., .4, vUv2.y));`;
  const fabric = (color, hem) => {
    const m = toon({ key: 'cloth', color, side: THREE.DoubleSide, vertexHead: 'varying vec2 vUv2;\n', vertex: 'vUv2 = uv;', albedo: wool, uniforms: { uHem: { value: new THREE.Color(hem) }, uFlash: flash } });
    const compile = m.onBeforeCompile;
    m.onBeforeCompile = shader => { compile(shader); shader.fragmentShader = 'varying vec2 vUv2; uniform vec3 uHem;\n' + shader.fragmentShader; };
    return m;
  };
  const cape = new Cloth(9, 9, .082, .100, fabric(0x9e3524, 0xd99a48));
  const scarfs = [new Cloth(3, 10, .052, .082, fabric(0x1f8f8c, 0xf0dcae)), new Cloth(3, 8, .048, .078, fabric(0x24a09a, 0xf0dcae))];
  // A rolled scarf round the neck.
  const collar = new THREE.Mesh(new THREE.TorusGeometry(.205, .075, 8, 22).rotateX(Math.PI / 2), toon({ key: 'collar', color: 0x1f8f8c, uniforms: { uFlash: flash } }));
  collar.scale.set(1, 1.05, .94);
  collar.castShadow = true;
  // A short mantle over the shoulders: the cape hangs out from under it.
  const mantle = new THREE.Mesh(new THREE.LatheGeometry([[.15, .03], [.23, .015], [.315, -.05], [.365, -.13], [.395, -.22], [.40, -.235]].map(p => new THREE.Vector2(...p)), 22), fabric(0xb04329, 0xd99a48));
  mantle.castShadow = mantle.receiveShadow = true;
  const world = new THREE.Group();
  world.add(cape.mesh, ...scarfs.map(s => s.mesh), collar, mantle);

  const mixer = new THREE.AnimationMixer(model), actions = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  let current = null;
  function play(name, { fade = .12, speed = 1, once = false, from = 0, again = false } = {}) {
    const next = actions[name];
    if (current === next && !again) { next.timeScale = speed; return; }
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat);
    next.clampWhenFinished = once;
    next.time = from;
    next.timeScale = speed;
    next.play();
    if (current && current !== next) next.crossFadeFrom(current, fade, false);
    else if (current === next) next.setEffectiveWeight(1);
    current = next;
  }
  play('Idle');
  const strikes = [
    { clip: '1H_Melee_Attack_Slice_Diagonal', hit: .40, end: .78 },
    { clip: '1H_Melee_Attack_Slice_Horizontal', hit: .42, end: .80 },
    { clip: '2H_Melee_Attack_Spin', hit: .42, end: .95 }
  ];
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q = new THREE.Quaternion(), speed = new THREE.Vector3(), last = new THREE.Vector3();
  const body = [[0, 0, 0, .285], [0, 0, 0, .29]], neckBall = [0, 0, 0, .24], scarfBody = [neckBall, ...body];
  let yaw = null, strike = -1, lean = 0, run_ = 0, state = '', hot = 0, hit = 0, cheer = 0, bank = 0;
  let fx, fz, time;
  const capeWind = (a, row, k) => {
    const g = Math.sin(time * 2.1 + k * .13) * .5 + Math.sin(time * 5.3 + k * .31) * .3;
    return a === 0 ? (.86 * (1.9 + g * 2.6) - fx * run_ * 1.6) * row : a === 1 ? -12.5 + g * 1.2 * row : (.51 * (1.9 + g * 2.6) - fz * run_ * 1.6) * row;
  };
  const scarfWind = scarfs.map((_, n) => (a, row) => {
    const g = Math.sin(time * 3.3 + row * 4 + n * 2) * .8 + Math.sin(time * 7.1 + row * 7) * .4;
    return a === 0 ? (.86 * (5.2 + g * 4) - fx * run_ * 5) * (.3 + row) : a === 1 ? -5.6 + run_ * 3 * row + g * 2.4 * row : (.51 * (5.2 + g * 4) - fz * run_ * 5) * (.3 + row);
  });

  return {
    group, world, bones,
    hurt() { hit = .34; },
    cheer() { cheer = 2.2; },
    stopCheer() { cheer = 0; },
    reset() { cape.fresh = true; for (const s of scarfs) s.fresh = true; yaw = null; cheer = hit = 0; },
    /** where the sword tip is, for sparks */
    tip(out) { return hand.localToWorld(out.set(0, 1.2, 0)); },
    update(run, x, y, z, dt, real, fast) {
      const h = run.hero, goal = Math.atan2(h.fx, h.fz);
      if (yaw === null) { yaw = goal; last.set(x, y, z); }
      let d = (goal - yaw) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      const turned = d * (1 - Math.exp(-(h.state === 'strike' ? 34 : 17) * dt));
      yaw += turned;
      bank = ease(bank, dt > 0 ? Math.max(-.30, Math.min(.30, -turned / dt * .035)) : bank, 9, dt);
      group.position.set(x, y, z);
      group.rotation.y = yaw;
      const pace = Math.hypot(h.vx, h.vz);
      run_ = ease(run_, h.state === 'move' ? Math.min(1, pace / 5.5) : 0, 14, dt);
      lean = ease(lean, h.state === 'dash' ? .42 : run_ * .13, 12, dt);
      hit = Math.max(0, hit - dt);
      cheer = Math.max(0, cheer - dt);
      if (h.state === 'strike') {
        // The sim owns the timing; the clip is bent so that its cut falls on the active ticks.
        const s = strikes[h.strikeIndex], action = actions[s.clip], length = action.getClip().duration;
        const sword = run.tuning.sword, [windup, active, rest] = (run.cards.includes('quick') ? sword.quick : sword.times)[h.strikeIndex], t = h.stateTick;
        if (strike !== h.strikeIndex || state !== 'strike' || t < (action.userData ?? 0)) play(s.clip, { fade: .05, once: true, again: true, speed: 0 });
        action.userData = t;
        strike = h.strikeIndex;
        const a = s.hit - .20, b = s.hit + .16, f = t + fast;
        const k = f < windup ? a * (.35 + .65 * (f / windup) ** .7) : f < windup + active ? a + (b - a) * ((f - windup) / active) : b + (s.end - b) * Math.min(1, (f - windup - active) / rest) ** .6;
        action.time = k * length;
      } else {
        strike = -1;
        if (h.state === 'down') play('Death_A', { fade: .08, once: true, speed: 1.25 });
        else if (h.state === 'dash') play('Dodge_Forward', { fade: .04, once: true, speed: 1.5, again: state !== 'dash' });
        else if (hit > .05) play('Hit_A', { fade: .04, once: true, speed: 1.5 });
        else if (cheer > 0) play('Cheer', { fade: .18 });
        else if (run_ > .12) play('Running_A', { fade: .14, speed: .65 + run_ * .62 });
        else play('Idle', { fade: .22 });
      }
      state = h.state;
      mixer.update(dt);
      shape(bones, PROPORTIONS);
      inner.position.y = .165;                               // the longer legs need room
      inner.rotation.x = lean;
      inner.rotation.z = bank;
      hot = ease(hot, h.state === 'strike' && h.strikePhase !== 'recovery' ? 1 : 0, 14, dt);
      steel.userData.uniforms.uHot.value = hot;
      const blink = h.immune > 0 && h.state !== 'down' && h.immune % 12 < 6;
      flash.value = ease(flash.value, hit > .22 ? .85 : blink ? .22 : 0, 26, real);
      group.updateMatrixWorld(true);

      // Cloth: pinned at the shoulders, dragged by how you move, stirred by the wind.
      speed.set(x, y, z).sub(last);
      if (speed.length() > 1.2) { speed.set(0, 0, 0); cape.fresh = true; for (const s of scarfs) s.fresh = true; }
      last.set(x, y, z);
      if (dt > 0) {
        const chest = bones.chest;
        time = shared.uTime.value;
        chest.getWorldPosition(v1);
        bones.hips.getWorldPosition(v2);
        bones.head.getWorldPosition(v3);
        fx = Math.sin(yaw); fz = Math.cos(yaw);
        const sx = fz, sz = -fx;
        const neck = v3.y + .02, floor = ground(x, z), hem = floor === null ? null : floor + .05;
        for (let i = 0; i < cape.pins.length; i++) {
          const s = (i / 8 - .5) * 2, back = -.10 - .115 * (1 - s * s);
          cape.pins[i].set(v3.x + sx * s * .285 + fx * back, neck - .075 - .05 * s * s, v3.z + sz * s * .285 + fz * back);
        }
        body[0][0] = v1.x + fx * .02; body[0][1] = (v1.y + v2.y) / 2 + .08; body[0][2] = v1.z + fz * .02;
        body[1][0] = v2.x + fx * .04; body[1][1] = v2.y - .06; body[1][2] = v2.z + fz * .04;
        neckBall[0] = v3.x; neckBall[1] = v3.y - .1; neckBall[2] = v3.z;
        cape.step(dt, capeWind, body, hem, speed);
        for (let n = 0; n < scarfs.length; n++) {
          const scarf = scarfs[n], s = n ? -.13 : -.05, mx = v3.x + sx * s - fx * .25, mz = v3.z + sz * s - fz * .25;
          for (let i = -1; i <= 1; i++) scarf.pins[i + 1].set(mx + sx * i * .045, neck + .02 + i * .014, mz + sz * i * .045);
          scarf.step(dt, scarfWind[n], scarfBody, hem, speed);
        }
        collar.position.set(v3.x, neck - .03, v3.z);
        collar.rotation.set(lean * .8, yaw, 0, 'YXZ');
        mantle.position.set(v3.x, neck - .07, v3.z);
        mantle.rotation.set(lean * .9, yaw, bank, 'YXZ');
        mantle.scale.set(1, 1, .86);
      }
    }
  };
}
