// Light and motion that belongs to no body: warnings on the ground, the beam, sparks, cut grass, dust, drifting seeds.
import * as THREE from 'three';
import { NOISE, shared, MEADOW } from './light.js';
import { BEAM_Y } from './stages/meadow/ruins.js';
import { FLOOR, PLACES, height } from '../levels/meadow/land.js';

const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const glowing = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

// ---------------------------------------------------------------- particles: one draw for all
const MOST = 420, SHAPE = { leaf: 0, spark: 1, dust: 2, star: 3 };
class Bits {
  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1), geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.paint = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPlace', this.place);
    geometry.setAttribute('aPaint', this.paint);
    geometry.setAttribute('aShape', this.shape);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      ...glowing,
      vertexShader: /* glsl */`
attribute vec4 aPlace; attribute vec4 aPaint; attribute vec4 aShape; varying vec2 vP; varying vec4 vPaint; varying float vKind;
void main() {
  vP = position.xy * 2.; vPaint = aPaint; vKind = aShape.x;
  vec4 c = viewMatrix * vec4(aPlace.xyz, 1.);
  vec2 q = position.xy * vec2(aShape.w, 1.); float s = sin(aShape.y), k = cos(aShape.y);
  if (aShape.z > 0.) { q.x *= abs(cos(aShape.z)) * .8 + .2; }
  c.xy += vec2(q.x * k - q.y * s, q.x * s + q.y * k) * aPlace.w;
  gl_Position = projectionMatrix * c;
}`,
      fragmentShader: /* glsl */`
varying vec2 vP; varying vec4 vPaint; varying float vKind;
void main() {
  float a; vec3 c = vPaint.rgb;
  if (vKind < .5) { a = step(abs(vP.x), (1. - vP.y * vP.y) * .85); c *= .8 + .4 * step(0., vP.x); gl_FragColor = vec4(c * a, a) * vPaint.a; }
  else if (vKind < 1.5) { a = smoothstep(1., .0, length(vP * vec2(1., 1.))); a *= a; gl_FragColor = vec4(c * a * 2. + vec3(1.) * a * a * a * 1.4, a * .3) * vPaint.a; }
  else if (vKind < 2.5) { float d = length(vP); a = smoothstep(1., .55, d) * .75; c *= .82 + .28 * smoothstep(-.5, .8, vP.y - vP.x * .5); gl_FragColor = vec4(c * a, a) * vPaint.a; }
  else { float d = length(vP); a = smoothstep(1., 0., d) * .35 + smoothstep(.16, .0, abs(vP.x) * (1. + 3. * abs(vP.y))) * smoothstep(1., .2, abs(vP.y)) + smoothstep(.16, .0, abs(vP.y) * (1. + 3. * abs(vP.x))) * smoothstep(1., .2, abs(vP.x)); gl_FragColor = vec4(c * a * 1.6, a * .2) * vPaint.a; }
}`
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.all = [];
  }
  add(kind, x, y, z, o = {}) {
    if (this.all.length >= MOST) this.all.shift();
    this.all.push({ kind: SHAPE[kind], x, y, z, vx: 0, vy: 0, vz: 0, size: .1, grow: 0, life: .5, t: 0, color: [1, 1, 1], alpha: 1, spin: 0, turn: rand(6.28), flip: 0, long: 1, fall: 0, drag: 1, floor: -99, ...o });
  }
  update(dt) {
    this.all = this.all.filter(p => (p.t += dt) < p.life);
    this.all.forEach((p, i) => {
      const k = p.t / p.life, d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy = p.vy * d - p.fall * dt; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vx = p.vz = p.vy = 0; p.spin = p.flip = 0; }
      p.turn += p.spin * dt;
      this.place.setXYZW(i, p.x, p.y, p.z, (p.size + p.grow * Math.sqrt(k)) * (p.kind === 1 || p.kind === 3 ? 1 - k * k : 1));
      this.paint.setXYZW(i, ...p.color, p.alpha * (p.kind === 2 ? (1 - k) ** 1.4 : Math.min(1, (1 - k) * 3)));
      this.shape.setXYZW(i, p.kind, p.turn, p.flip ? p.t * p.flip + .01 : 0, p.long);
    });
    this.mesh.geometry.instanceCount = this.all.length;
    this.place.needsUpdate = this.paint.needsUpdate = this.shape.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- warnings: the same shapes that do the damage
const MARK = /* glsl */`
varying vec2 vLocal; uniform float uKind; uniform vec2 uSize; uniform float uHalf; uniform float uFill; uniform float uAlpha; uniform float uTime;
${NOISE}
void main() {
  float edge, inside, fill;
  if (uKind < 1.5) {
    float r = length(vLocal), a = abs(atan(vLocal.x, vLocal.y));
    float rim = uSize.x - r, side = uKind < .5 ? 99. : (uHalf > 1.56 ? vLocal.y : sin(clamp(uHalf - a, -1.5, 1.5)) * r);
    inside = min(rim, side); fill = r / uSize.x;
  } else { inside = min(uSize.y - abs(vLocal.x), min(vLocal.y, uSize.x - vLocal.y)); fill = vLocal.y / uSize.x; }
  if (inside < 0.) discard;
  edge = smoothstep(.085, .045, inside);
  float ring = smoothstep(.10, .0, abs(fill - uFill)) * step(fill, uFill + .04);
  float body = step(fill, uFill) * .40 + .24 + .07 * smoothstep(.45, .6, vnoise(vLocal * 2.6 + uTime * .3));
  float k = max(max(edge * .95, body), ring * .8) * uAlpha;
  gl_FragColor = vec4(mix(vec3(1.05, .10, .06), vec3(1.7, .50, .30), max(edge, ring) * .5) * k, k * .95);
}`;
function makeMark() {
  const uniforms = { uKind: { value: 0 }, uSize: { value: new THREE.Vector2() }, uHalf: { value: 0 }, uFill: { value: 0 }, uAlpha: { value: 0 }, uTime: shared.uTime, uWorld: shared.uWorld };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 18, 18).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    ...glowing, uniforms, side: THREE.DoubleSide, fragmentShader: MARK, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: /* glsl */`
varying vec2 vLocal; uniform float uKind; uniform vec2 uSize;
${NOISE}${MEADOW}
void main() {
  vec2 size = uKind < 1.5 ? vec2(uSize.x * 2.1) : vec2(uSize.y * 2.1, uSize.x * 1.02);
  vLocal = vec2(position.x * size.x, -position.z * size.y); if (uKind > 1.5) vLocal.y += uSize.x * .5;
  vec4 p = modelMatrix * vec4(vLocal.x, 0., vLocal.y, 1.);
  p.y = p.z < 3. ? ${(FLOOR + .07).toFixed(2)} : world(p.xz).r + .12;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, uniforms };
}

// ---------------------------------------------------------------- the beam
function makeBeam() {
  const group = new THREE.Group(), uniforms = { uTime: shared.uTime, uPower: { value: 1 } }, strips = [];
  const material = new THREE.ShaderMaterial({
    ...glowing, uniforms, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
attribute vec3 ahead; varying vec2 vUv2; varying float vLong; uniform float uTime;
void main() {
  vec3 p = (modelMatrix * vec4(position, 1.)).xyz, d = normalize(mat3(modelMatrix) * vec3(0., 0., 1.)), side = normalize(cross(d, cameraPosition - p));
  vUv2 = uv; vLong = length(mat3(modelMatrix) * vec3(0., 0., 1.)) * uv.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p + side * (uv.x - .5) * .85, 1.);
}`,
    fragmentShader: /* glsl */`
varying vec2 vUv2; varying float vLong; uniform float uTime; uniform float uPower;
${NOISE}
void main() {
  float x = abs(vUv2.x - .5) * 2.;
  float run = vnoise(vec2(vLong * 2.6 - uTime * 7., vUv2.x * 5.));
  float core = smoothstep(.15, .05, x), halo = pow(max(1. - x, 0.), 3.2);
  float k = halo * (.30 + .24 * run) + core * 1.1;
  gl_FragColor = vec4((vec3(1.5, .82, .28) * halo * (.45 + .4 * run) + vec3(2.2, 1.75, 1.05) * core) * uPower, k * .28 * uPower);
}`
  });
  const plane = new THREE.BufferGeometry();
  plane.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1], 3));
  plane.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  plane.setIndex([0, 1, 2, 2, 1, 3]);
  for (let i = 0; i < 4; i++) {
    const strip = new THREE.Mesh(plane, material);
    strip.frustumCulled = false;
    strip.renderOrder = 7;
    strips.push(strip);
    group.add(strip);
  }
  return {
    group, end: new THREE.Vector3(),
    update(points) {
      strips.forEach((strip, i) => {
        const a = points[i], b = points[i + 1];
        strip.visible = !!b;
        if (!b) return;
        const l = Math.hypot(b.x - a.x, b.z - a.z);
        strip.position.set(a.x, BEAM_Y, a.z);
        strip.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        strip.scale.set(1, 1, Math.max(.01, l));
        strip.updateMatrixWorld();
      });
      const last = points[points.length - 1];
      this.end.set(last.x, BEAM_Y, last.z);
    }
  };
}

// ---------------------------------------------------------------- seeds and dust in the low sun
function makeMotes() {
  const n = 190, at = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) at[i] = Math.random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  const mesh = new THREE.Points(geometry, new THREE.ShaderMaterial({
    ...glowing, uniforms: { uTime: shared.uTime, uSun: shared.uSun, uScale: { value: 600 } },
    vertexShader: /* glsl */`
uniform float uTime; uniform vec3 uSun; uniform float uScale; varying float vA;
void main() {
  vec3 box = vec3(26., 7., 26.), drift = vec3(uTime * .55, sin(uTime * .4 + position.x * 20.) * .35, uTime * .30) + vec3(sin(uTime * .9 + position.z * 30.), 0., cos(uTime * .7 + position.y * 30.)) * .4;
  vec3 p = mod(position * box + drift - cameraPosition, box) - box * .5 + cameraPosition;
  vec4 m = viewMatrix * vec4(p, 1.); float far = -m.z;
  float light = pow(max(dot(normalize(p - cameraPosition), uSun), 0.), 3.);
  vA = smoothstep(13., 8., far) * smoothstep(.6, 2.4, far) * (.16 + light * 1.1) * (.6 + .4 * sin(uTime * 2. + position.x * 50.));
  gl_PointSize = uScale * (.018 + .022 * position.y) / max(far, .1);
  gl_Position = projectionMatrix * m;
}`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2., a = smoothstep(1., .2, d) * vA; gl_FragColor = vec4(vec3(1.5, 1.2, .75) * a, a * .2); }'
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

// A soft shaft of light that always faces you: over the temple, out of a chest.
function makeShaft(color, width, tall, solid = .12) {
  const uniforms = { uSolid: { value: solid }, uPower: { value: 0 }, uColor: { value: new THREE.Color(color) }, uTime: shared.uTime, uSize: { value: new THREE.Vector2(width, tall) } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), new THREE.ShaderMaterial({
    ...glowing, uniforms, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; uniform vec2 uSize; void main() { vUv = uv; vec3 p = (modelMatrix * vec4(0., 0., 0., 1.)).xyz; vec3 e = cameraPosition - p; vec3 s = normalize(vec3(e.z, 0., -e.x)); gl_Position = projectionMatrix * viewMatrix * vec4(p + s * position.x * uSize.x + vec3(0., position.y * uSize.y, 0.), 1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uPower; uniform float uSolid; uniform vec3 uColor; uniform float uTime;
${NOISE}
void main() { float x = abs(vUv.x - .5) * 2. / mix(.45, 1., vUv.y); float k = pow(max(1. - x, 0.), 2.2) * pow(max(1. - vUv.y, 0.), 1.3) * smoothstep(0., .06, vUv.y); k *= .75 + .5 * vnoise(vec2(vUv.x * 9. + uTime * .2, vUv.y * 2. - uTime * .5)); gl_FragColor = vec4(uColor * k * uPower, k * uSolid * min(uPower, 1.)); }`
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return { mesh, uniforms };
}

function makeCrescent() {
  const shape = [], index = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18 - .5) * 2.5, w = Math.cos(a * 1.22) * .30;
    shape.push(Math.sin(a) * 1.15, 0, Math.cos(a) * 1.15 - .8, Math.sin(a) * (1.15 - w), 0, Math.cos(a) * (1.15 - w) - .8);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(shape, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ ...glowing, color: new THREE.Color(1.5, 1.35, .95), side: THREE.DoubleSide, opacity: .7 }));
  mesh.visible = false;
  return mesh;
}

// The cut itself: a crescent of light that runs round the hero from one side to the other.
function makeArc() {
  const at = [], index = [], n = 36;
  for (let i = 0; i <= n; i++) { at.push(i / n, 0, 0, i / n, 1, 0); if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  const uniforms = { uT: { value: 1 }, uHalf: { value: 1 }, uReach: { value: 2.2 }, uTilt: { value: 0 }, uColor: { value: new THREE.Color() } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    ...glowing, uniforms, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
uniform float uHalf; uniform float uReach; uniform float uTilt; varying vec2 vP;
void main() {
  vP = position.xy; float a = (position.x - .5) * 2. * uHalf, thin = sin(clamp(position.x, .0, 1.) * 3.1416);
  float r = uReach * mix(1. - .58 * thin, 1., position.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(sin(a) * r, .92 + uTilt * sin(a) * r * .42 + max(cos(a), 0.) * r * .16, cos(a) * r, 1.);
}`,
    fragmentShader: /* glsl */`
uniform float uT; uniform vec3 uColor; varying vec2 vP;
void main() {
  float side = clamp(vP.y, 0., 1.), head = min(1., uT * 2.1), behind = head - vP.x; if (behind < 0.) discard;
  float tail = pow(max(1. - behind / .85, 0.), 1.5) * (1. - smoothstep(.45, 1., uT));
  float rim = smoothstep(.55, .95, side) * smoothstep(1., .97, side), body = pow(side, 2.2) * smoothstep(1., .96, side);
  float streak = .7 + .3 * step(.5, fract(side * 5.3 + .2));
  gl_FragColor = vec4((uColor * body * 1.25 * streak + vec3(2.4, 2.2, 1.8) * rim * tail) * tail, body * tail * .55);
}`
  }));
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = 8;
  return { mesh, uniforms, long: .2 };
}

const GOLD = [1.0, .72, .30], CORAL = [1, .36, .22], PALE = [1, .88, .62], DUST = [.56, .47, .40], GREEN = [.36, .42, .10];

export function makeEffects() {
  const group = new THREE.Group(), bits = new Bits(), beam = makeBeam(), motes = makeMotes();
  const marks = Array.from({ length: 7 }, makeMark), winds = [makeCrescent(), makeCrescent(), makeCrescent()], arc = makeArc();
  const temple = makeShaft(0xffb45e, 13, 95), chest = makeShaft(0xffc46a, 2.4, 4.6), first = makeShaft(0xffa838, 13, 150, .7);
  temple.mesh.position.set(PLACES.temple.x, PLACES.temple.y + 14, PLACES.temple.z);
  const slash = makeSlash();
  group.add(arc.mesh, first.mesh, bits.mesh, beam.group, motes, temple.mesh, chest.mesh, slash.mesh, ...marks.map(m => m.mesh), ...winds);
  const ground = (x, z) => z < 1 ? FLOOR : height(x, z);
  const burst = (n, make) => { for (let i = 0; i < n; i++) make(rand(6.283), i); };
  const sparks = (x, y, z, n, color, fast, fx = 0, fz = 0) => burst(n, a => {
    const s = rand(.3, 1) * fast;
    bits.add('spark', x, y, z, { vx: Math.cos(a) * s + fx * fast * .6, vy: rand(-.2, .9) * fast * .7, vz: Math.sin(a) * s + fz * fast * .6, size: rand(.08, .2), life: rand(.16, .42), color, fall: 9, drag: 3 });
  });
  const dust = (x, y, z, n, spread, size = .5, color = DUST) => burst(n, a => {
    const s = rand(.5, 1) * spread;
    bits.add('dust', x + Math.cos(a) * spread * .12, y + rand(.05, .25), z + Math.sin(a) * spread * .12, { vx: Math.cos(a) * s, vy: rand(.3, 1.1), vz: Math.sin(a) * s, size: size * rand(.5, 1), grow: size * 1.1, life: rand(.45, .95), color, alpha: .55, drag: 3.2 });
  });
  let power = 0, step = 0, chestGlow = 0;
  return {
    group, bits, beam, sparks, dust, motes, slash,
    reset() { bits.all = []; chestGlow = 0; first.uniforms.uPower.value = 0; arc.mesh.visible = false; },
    /** The first light of the temple and the beam that stands on it. */
    lamp: first.mesh.position,
    leaves(spots, fx, fz) {
      for (const [x, z] of spots.slice(0, 46)) {
        const g = rand(.75, 1.25), dry = Math.random() < .25;
        bits.add('leaf', x, ground(x, z) + rand(.15, .6), z, {
          vx: fx * rand(1, 3.4) + rand(-1.4, 1.4), vy: rand(1.4, 4.2), vz: fz * rand(1, 3.4) + rand(-1.4, 1.4), size: rand(.16, .34), long: .26, life: rand(.7, 1.5),
          color: dry ? [.60 * g, .48 * g, .16 * g] : [GREEN[0] * g, GREEN[1] * g, GREEN[2] * g], fall: 5.4, drag: 2.0, spin: rand(-11, 11), flip: rand(5, 14), floor: ground(x, z) + .04
        });
      }
    },
    event(e, run) {
      const y = e.x === undefined ? 0 : ground(e.x, e.z);
      switch (e.type) {
        case 'swing': {
          const u = arc.uniforms, way = e.index === 1 ? -1 : 1;
          u.uT.value = 0; u.uHalf.value = e.half * 1.12; u.uReach.value = e.reach * .96; u.uTilt.value = [.55, -.12, 0][e.index];
          u.uColor.value.set(run.cards.includes('ember') ? 0xff7a2c : 0xffd27a);
          arc.long = e.index === 2 ? .30 : .21;
          arc.mesh.scale.set(way, 1, 1);
          arc.mesh.rotation.y = Math.atan2(e.fx, e.fz);
          arc.mesh.visible = true;
          break;
        }
        case 'hit': {
          const big = e.index === 2, high = y + (e.enemyType === 'warden' ? 1.6 : e.enemyType === 'blob' ? .45 : .9);
          sparks(e.x, high, e.z, big ? 18 : 10, PALE, big ? 8 : 5.5, e.fx, e.fz);
          bits.add('star', e.x, high, e.z, { size: big ? 2.1 : 1.35, life: .13, color: PALE, turn: rand(1.5) });
          if (e.enemyType === 'blob') burst(7, a => bits.add('dust', e.x, high, e.z, { vx: Math.cos(a) * 2.2 + e.fx * 2, vy: rand(1, 3), vz: Math.sin(a) * 2.2 + e.fz * 2, size: rand(.10, .22), life: .5, color: [.40, .13, .42], alpha: .95, fall: 10, drag: 1 }));
          else if (e.enemyType !== 'raider') burst(6, a => bits.add('leaf', e.x, high, e.z, { vx: Math.cos(a) * 2.6, vy: rand(1, 3.4), vz: Math.sin(a) * 2.6, size: rand(.08, .2), long: .9, life: .7, color: [.46, .40, .34], fall: 12, spin: rand(-9, 9), floor: y + .04 }));
          break;
        }
        case 'kill': dust(e.x, y + .3, e.z, 9, 2.4, .6, e.enemyType === 'blob' ? [.42, .20, .46] : DUST); sparks(e.x, y + .6, e.z, 12, GOLD, 4); break;
        case 'dash': dust(e.x, y, e.z, 5, 1.2, .32); break;
        case 'dashHit': sparks(e.x, y + .8, e.z, 14, [.8, .95, 1], 7); break;
        case 'windHit': sparks(e.x, y + .8, e.z, 10, PALE, 6); break;
        case 'hurt': sparks(e.x, y + .9, e.z, 10, CORAL, 5, e.fx, e.fz); break;
        case 'strike':
          if (e.enemyType === 'warden' && e.move !== 'stones') { dust(e.x, FLOOR, e.z, 22, e.move === 'slam' ? 6.5 : 5, .9); this.stones(e.x, FLOOR, e.z, 12); }
          else if (e.enemyType === 'blob') dust(e.x, y, e.z, 7, 2.4, .35);
          break;
        case 'stone': this.stones(e.x, FLOOR, e.z, 16); dust(e.x, FLOOR, e.z, 12, 2.8, .7); slash.pillar(e.x, e.z); break;
        case 'crash': dust(e.x, y, e.z, 16, 3.4, .8); this.stones(e.x, y, e.z, 10); break;
        case 'spawn': dust(e.x, y, e.z, 9, 1.8, .5); break;
        case 'mirror': sparks(e.x, BEAM_Y, e.z, 9, PALE, 4); dust(e.x, BEAM_Y - 1, e.z, 4, .9, .25); break;
        case 'fed': { const p = e.name === 'eye' ? PLACES.eye : PLACES[`mirror${e.name}`]; if (p) { sparks(p.x, BEAM_Y, p.z, 16, GOLD, 4.5); bits.add('star', p.x, BEAM_Y, p.z, { size: 2.4, life: .3, color: GOLD }); } break; }
        case 'chest': chestGlow = 1; chest.mesh.position.set(e.x, FLOOR + .5, e.z); burst(22, a => bits.add('spark', e.x + Math.cos(a) * .4, FLOOR + .7, e.z + Math.sin(a) * .25, { vx: Math.cos(a) * .8, vy: rand(1.2, 4), vz: Math.sin(a) * .8, size: rand(.08, .2), life: rand(.6, 1.5), color: GOLD, drag: 1.4 })); break;
        case 'heal': { const h = run.hero, hy = ground(h.x, h.z); burst(12, a => bits.add('spark', h.x + Math.cos(a) * .5, hy + rand(.2, 1), h.z + Math.sin(a) * .5, { vy: rand(.8, 2), size: .16, life: rand(.4, .9), color: [1, .50, .36] })); break; }
        case 'wake': dust(PLACES.statue.x, FLOOR, PLACES.statue.z, 20, 3.4, .8); this.stones(PLACES.statue.x, FLOOR + 1.6, PLACES.statue.z, 14); break;
      }
    },
    stones(x, y, z, n) {
      burst(n, a => { const s = rand(1.4, 4.6); bits.add('leaf', x + Math.cos(a) * .6, y + .1, z + Math.sin(a) * .6, { vx: Math.cos(a) * s, vy: rand(2.4, 6.4), vz: Math.sin(a) * s, size: rand(.12, .32), long: .85, life: rand(.7, 1.2), color: [.50, .42, .36], fall: 15, drag: .6, spin: rand(-9, 9), floor: y + .05 }); });
    },
    update(run, mix, x, y, z, dt, real, camera, moving) {
      for (const [i, m] of marks.entries()) {
        const mark = run.marks[i];
        m.mesh.visible = !!mark;
        if (!mark) continue;
        const u = m.uniforms, t = (mark.t + mix) / mark.total;
        u.uKind.value = mark.kind === 'circle' ? 0 : mark.kind === 'sector' ? 1 : 2;
        u.uSize.value.set(mark.kind === 'line' ? mark.length : mark.r, mark.width ?? 0);
        u.uHalf.value = mark.half ?? 0;
        u.uFill.value = Math.min(1, t);
        u.uAlpha.value = Math.min(1, mark.t / 6) * (t > 1 ? .55 : 1);
        m.mesh.material.depthTest = mark.z < 3;
        m.mesh.position.set(mark.x, 0, mark.z);
        m.mesh.rotation.y = Math.atan2(mark.fx ?? 0, mark.fz ?? 1);
      }
      winds.forEach((w, i) => {
        const p = run.projectiles[i];
        w.visible = !!p;
        if (!p) return;
        w.position.set(p.x, ground(p.x, p.z) + .85, p.z);
        w.rotation.y = Math.atan2(p.fx, p.fz);
        if (dt > 0 && Math.random() < .5) bits.add('spark', p.x + rand(-.7, .7), w.position.y, p.z + rand(-.7, .7), { vx: p.fx * 3, vz: p.fz * 3, size: .12, life: .25, color: PALE });
      });
      if (arc.mesh.visible) {
        arc.mesh.position.set(x, y, z);
        arc.uniforms.uT.value += dt / arc.long;
        arc.mesh.visible = arc.uniforms.uT.value < 1;
      }
      const won = first.uniforms.uPower;
      won.value += ((run.stepName === 'end' ? 1.9 : 0) - won.value) * (1 - Math.exp(-(run.stepName === 'end' ? .8 : 9) * dt));
      first.mesh.visible = won.value > .01;
      beam.group.visible = run.stepName !== 'warden' && run.stepName !== 'end';
      beam.update(run.story.beam.points);
      if (dt > 0 && Math.random() < dt * 22 && beam.group.visible) {
        const p = beam.end, a = rand(6.28);
        bits.add('spark', p.x, p.y, p.z, { vx: Math.cos(a) * 1.4, vy: rand(-.4, 1.6), vz: Math.sin(a) * 1.4, size: .13, life: .35, color: GOLD, fall: 3 });
      }
      const front = run.gates.front === 'opening', t = run.gateTick.front / 60;
      if (dt > 0 && front && t > .2 && Math.random() < dt * 60) dust(rand(-2, 2), FLOOR, 2.5, 1, 1, .6);
      power += (.75 - power) * (1 - Math.exp(-.9 * dt));
      temple.uniforms.uPower.value = power * (.9 + .1 * Math.sin(shared.uTime.value * .8));
      chestGlow = Math.max(0, chestGlow - real * (run.status === 'choosing' ? 0 : .9));
      chest.uniforms.uPower.value = chestGlow * 1.5;
      chest.mesh.visible = chestGlow > 0;
      // Feet in the grass and dust of the path.
      if (moving && dt > 0) {
        step += dt * moving;
        if (step > 1.6) { step = 0; if (z > 3) this.leaves([[x + rand(-.2, .2), z + rand(-.2, .2)]], 0, 0); else dust(x, y, z, 1, .4, .18); }
      }
      slash.update(dt);
      bits.update(dt);
      motes.material.uniforms.uScale.value = camera.userData.tall ?? 900;
    }
  };
}

// Ground waves: a ring that runs out, and a tooth of stone that breaks through.
function makeSlash() {
  const group = new THREE.Group(), teeth = [];
  const geometry = new THREE.ConeGeometry(.55, 1.9, 5, 1).translate(0, .75, 0);
  for (let i = 0; i < 4; i++) {
    const uniforms = { uTime: shared.uTime };
    const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x6d584a }));
    m.material.userData.uniforms = uniforms;
    m.visible = false;
    m.castShadow = true;
    group.add(m);
    teeth.push({ m, t: 9 });
  }
  let next = 0;
  return {
    mesh: group, teeth,
    pillar(x, z) { const t = teeth[next++ % teeth.length]; t.t = 0; t.m.position.set(x, FLOOR, z); t.m.rotation.y = rand(6); },
    update(dt) {
      for (const o of teeth) {
        o.t += dt;
        const up = o.t < .08 ? o.t / .08 : o.t < .5 ? 1 : Math.max(0, 1 - (o.t - .5) / .3);
        o.m.visible = o.t < .8;
        o.m.position.y = FLOOR - (1 - up) * 1.9;
      }
    }
  };
}
export { lerp };
