// Light and motion that belongs to no body: warnings, sparks, leaves, dust and drifting seeds.
import * as THREE from 'three';
import { NOISE, WORLD, defaultWorld, shared, stone, world } from './light.js';

export const heroCues = new WeakMap(), fireCuts = new WeakMap(), bladePoses = new WeakMap();

export const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export const glowing = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

// ---------------------------------------------------------------- particles: one draw for all
const MOST = 420, SHAPE = { leaf: 0, spark: 1, dust: 2, star: 3, crumb: 4 };
const PARTICLE = { vx: 0, vy: 0, vz: 0, size: .1, grow: 0, life: .5, t: 0, color: [1, 1, 1], alpha: 1, spin: 0, flip: 0, long: 1, fall: 0, drag: 1, floor: -99 };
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
  else if (vKind < 3.5) { float d = length(vP); a = smoothstep(1., 0., d) * .35 + smoothstep(.16, .0, abs(vP.x) * (1. + 3. * abs(vP.y))) * smoothstep(1., .2, abs(vP.y)) + smoothstep(.16, .0, abs(vP.y) * (1. + 3. * abs(vP.x))) * smoothstep(1., .2, abs(vP.x)); gl_FragColor = vec4(c * a * 1.6, a * .2) * vPaint.a; }
  else { a = step(abs(vP.x + vP.y * .28) + .45 * abs(vP.y), .83) * step(vP.y, .76); gl_FragColor = vec4(c * (.65 + .55 * step(vP.x, vP.y)), 1.) * a * vPaint.a; }
}`
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.all = [];
    this.free = Array.from({ length: MOST }, () => ({}));
  }
  add(kind, x, y, z, o) {
    const p = this.all.length === MOST ? this.all.shift() : this.free.pop();
    p.kind = SHAPE[kind]; p.x = x; p.y = y; p.z = z; p.turn = rand(6.28);
    this.all.push(Object.assign(p, PARTICLE, o));
  }
  reset() {
    for (const p of this.all) this.free.push(p);
    this.all.length = this.mesh.geometry.instanceCount = 0;
  }
  update(dt) {
    let i = 0;
    for (const p of this.all) {
      p.t += dt;
      if (p.t >= p.life) { this.free.push(p); continue; }
      this.all[i] = p;
      const k = p.t / p.life, d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy = p.vy * d - p.fall * dt; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vx = p.vz = p.vy = 0; p.spin = p.flip = 0; }
      p.turn += p.spin * dt;
      this.place.setXYZW(i, p.x, p.y, p.z, (p.size + p.grow * Math.sqrt(k)) * (p.kind === 1 || p.kind === 3 ? 1 - k * k : 1));
      this.paint.setXYZW(i, p.color[0], p.color[1], p.color[2], p.alpha * (p.kind === 2 ? (1 - k) ** 1.4 : Math.min(1, (1 - k) * 3)));
      this.shape.setXYZW(i, p.kind, p.turn, p.flip ? p.t * p.flip + .01 : 0, p.long);
      i++;
    }
    this.all.length = this.mesh.geometry.instanceCount = i;
    if (i) this.place.needsUpdate = this.paint.needsUpdate = this.shape.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- warnings: the same shapes that do the damage
const MARK = /* glsl */`
varying vec2 vLocal; uniform float uKind; uniform vec2 uSize; uniform float uHalf; uniform float uFill; uniform float uAlpha; uniform float uTime; uniform float uMeet;
${NOISE}
void main() {
  float edge, inside, fill;
  if (uKind > 2.5) {
    float r = length(vLocal), limit = uSize.x;
    if (r > limit) discard;
    bool low = uKind < 3.5;
    // The low wave reaches the hero exactly when it hits: a jump timed by the picture clears it.
    float front = limit * (low ? mix(.08, uMeet, uFill) : mix(1., .095, uFill));
    float gap = low ? front - r : abs(r - front);
    float crest = 1. - smoothstep(low ? .14 : .055, low ? .36 : .13, abs(r - front));
    float band = (1. - smoothstep(.14, low ? 1.3 : .25, gap)) * (low ? step(0., gap) : 1.);
    // The low wave rolls out with two smaller crests behind it: a thing to jump, not a place to leave.
    if (low) crest = max(crest, max(1. - smoothstep(.06, .16, abs(gap - .55)), 1. - smoothstep(.05, .12, abs(gap - 1.0))) * .6);
    float ray = abs(fract(atan(vLocal.y, vLocal.x) * (8. / 3.141593)) - .5);
    float teeth = (1. - smoothstep(.13, .31, ray)) * (1. - smoothstep(.13, .38, abs(r - front - .22)));
    float border = 1. - smoothstep(.035, .11, limit - r);
    float k = max(max(crest * .94, band * (low ? .36 : .48)), low ? border * .32 : teeth * .75);
    vec3 c = low ? mix(vec3(.15, .35, 1.15), vec3(.56, .94, 1.55), crest) : mix(vec3(.65, .24, 1.), vec3(1.35, .73, 1.65), crest);
    gl_FragColor = vec4(c * k, k * .8) * uAlpha;
    return;
  }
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
  const uniforms = { uKind: { value: 0 }, uSize: { value: new THREE.Vector2() }, uHalf: { value: 0 }, uFill: { value: 0 }, uMeet: { value: 1 }, uAlpha: { value: 0 }, uTime: shared.uTime, ...world, uLift: { value: 0 }, uBase: { value: 0 } };
  const geometry = new THREE.PlaneGeometry(1, 1, 18, 18).rotateX(-Math.PI / 2);
  const heights = new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aGround', heights);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    ...glowing, uniforms, side: THREE.DoubleSide, fragmentShader: MARK, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: /* glsl */`
attribute float aGround; varying vec2 vLocal; uniform float uKind; uniform vec2 uSize;
uniform float uLift, uBase;
${WORLD}
void main() {
  bool line = uKind > 1.5 && uKind < 2.5;
  vec2 size = line ? vec2(uSize.y * 2.1, uSize.x * 1.02) : vec2(uSize.x * 2.1);
  vLocal = vec2(position.x * size.x, -position.z * size.y); if (line) vLocal.y += uSize.x * .5;
  vec4 p = modelMatrix * vec4(vLocal.x, 0., vLocal.y, 1.);
  p.y = world(p.xz).r + aGround + uBase + uLift;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, uniforms, heights };
}

function placeMark(m, stage, mark, x, z) {
  const u = m.uniforms, line = mark.kind === 'line', turn = m.mesh.rotation.y;
  const samplesGround = shared.uWorld.value === defaultWorld;
  u.uLift.value = stage.lift?.(x, z) ?? .07;
  u.uBase.value = samplesGround ? stage.ground(x, z) ?? 0 : 0;
  m.mesh.material.depthTest = stage.markDepth?.(x, z) ?? true;
  if (!samplesGround && !m.sampled) return;
  const p = m.mesh.geometry.attributes.position, c = Math.cos(turn), s = Math.sin(turn);
  const width = (line ? u.uSize.value.y : u.uSize.value.x) * 2.1, depth = u.uSize.value.x * (line ? 1.02 : 2.1);
  const shift = line ? u.uSize.value.x * .5 : 0;
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * width, b = -p.getZ(i) * depth + shift;
    const y = samplesGround ? stage.ground(x + a * c + b * s, z - a * s + b * c) : null;
    m.heights.setX(i, y === null ? 0 : y - u.uBase.value);
  }
  m.sampled = samplesGround;
  m.heights.needsUpdate = true;
}

// ---------------------------------------------------------------- seeds and dust in the low sun
function makeMotes() {
  const n = 190, at = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) at[i] = Math.random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  const mesh = new THREE.Points(geometry, new THREE.ShaderMaterial({
    ...glowing, uniforms: { uTime: shared.uTime, uSun: shared.uSun, uScale: { value: 600 }, uMoteColor: shared.uMoteColor },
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
    fragmentShader: 'uniform vec3 uMoteColor; varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2., a = smoothstep(1., .2, d) * vA; gl_FragColor = vec4(uMoteColor * a, a * .2); }'
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

// A soft shaft of light that always faces you: over the temple, out of a chest.
export function makeShaft(color, width, tall, solid = .12) {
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
  const uniforms = { uT: { value: 1 }, uHalf: { value: 1 }, uReach: { value: 2.2 }, uTilt: { value: 0 }, uColor: { value: new THREE.Color() }, uFlame: { value: 0 } };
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
uniform float uT, uFlame; uniform vec3 uColor; varying vec2 vP;
${NOISE}
void main() {
  float side = clamp(vP.y, 0., 1.), head = min(1., uT * 2.1), behind = head - vP.x; if (behind < 0.) discard;
  float tail = pow(max(1. - behind / .85, 0.), 1.5) * (1. - smoothstep(.45, 1., uT));
  float rim = smoothstep(.55, .95, side) * smoothstep(1., .97, side), body = pow(side, 2.2) * smoothstep(1., .96, side);
  float streak = .7 + .3 * step(.5, fract(side * 5.3 + .2));
  if (uFlame > .5) {
    float noise = vnoise(vec2(vP.x * 24. - uT * 5., side * 7.));
    float tongue = smoothstep(.52 - noise * .48, .69, side) * (1. - smoothstep(.95, 1., side));
    float core = smoothstep(.70, .84, side) * (1. - smoothstep(.92, 1., side));
    gl_FragColor = vec4(vec3(1.48, .20, .025) * tongue + vec3(1.5, 1.22, .69) * core, tongue * .87) * tail;
    return;
  }
  gl_FragColor = vec4((uColor * body * 1.25 * streak + vec3(2.4, 2.2, 1.8) * rim * tail) * tail, body * tail * .55);
}`
  }));
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = 8;
  return { mesh, uniforms, long: .2 };
}

export const GOLD = [1.0, .72, .30], CORAL = [1, .36, .22], PALE = [1, .88, .62], DUST = [.56, .47, .40], GREEN = [.36, .42, .10];

export const burst = (n, make) => { for (let i = 0; i < n; i++) make(rand(6.283), i); };

const SLATE = [.33, .39, .46], FOAM = [.68, .91, 1.17], SMOKE = [.30, .26, .43], SWING_TILT = [.55, -.12, 0];

function makeSeaSplash() {
  const age = { value: 1 };
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    ...glowing, uniforms: { uAge: age }, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uAge; varying vec2 vP;
void main() {
  float a = 0., r = length(vP);
  for (int i = 0; i < 3; ++i) {
    float t = uAge - float(i) * .11;
    a += step(0., t) * (1. - smoothstep(.03, .14, abs(r - t * 3.9))) * (1. - uAge);
  }
  gl_FragColor = vec4(vec3(.70, .89, 1.2) * a, a * .72);
}`
  }));
  const column = makeShaft(0xd7f5ff, 2.8, 4.7, .82), group = new THREE.Group();
  group.add(ring, column.mesh);
  group.visible = false;
  return { group, age, column };
}

function makeBladePiece() {
  const outline = new THREE.Shape();
  outline.moveTo(-.083, -.44); outline.lineTo(.007, -.35); outline.lineTo(.084, -.43);
  outline.lineTo(.10, .17); outline.lineTo(.071, .40); outline.lineTo(0, .55);
  outline.lineTo(-.077, .40); outline.lineTo(-.10, .16);
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: .034, bevelEnabled: false }).translate(0, 0, -.017),
    new THREE.MeshBasicMaterial({ color: 0xa5abb4 }));
  mesh.visible = false;
  return mesh;
}

export function makeEffects() {
  const group = new THREE.Group(), bits = new Bits(), motes = makeMotes();
  const marks = Array.from({ length: 7 }, makeMark), winds = [makeCrescent(), makeCrescent(), makeCrescent()], arc = makeArc();
  const slash = makeSlash();
  const sea = makeSeaSplash(), blade = makeBladePiece(), bladeVelocity = new THREE.Vector3();
  group.add(arc.mesh, bits.mesh, motes, slash.mesh, sea.group, blade, ...marks.map(m => m.mesh), ...winds);
  let stage, ember = 0, bladeAge = 0;
  const emberBit = { color: GOLD, drag: 2.8 }, windBit = { size: .12, life: .25, color: PALE };
  const ground = (x, z) => stage.ground(x, z);
  const sparks = (x, y, z, n, color, fast, fx = 0, fz = 0) => burst(n, a => {
    const s = rand(.3, 1) * fast;
    bits.add('spark', x, y, z, { vx: Math.cos(a) * s + fx * fast * .6, vy: rand(-.2, .9) * fast * .7, vz: Math.sin(a) * s + fz * fast * .6, size: rand(.08, .2), life: rand(.16, .42), color, fall: 9, drag: 3 });
  });
  const dust = (x, y, z, n, spread, size = .5, color = DUST) => burst(n, a => {
    const s = rand(.5, 1) * spread;
    bits.add('dust', x + Math.cos(a) * spread * .12, y + rand(.05, .25), z + Math.sin(a) * spread * .12, { vx: Math.cos(a) * s, vy: rand(.3, 1.1), vz: Math.sin(a) * s, size: size * rand(.5, 1), grow: size * 1.1, life: rand(.45, .95), color, alpha: .55, drag: 3.2 });
  });
  const effects = {
    group, bits, sparks, dust, motes, slash, makeShaft,
    place(place) { stage = place; },
    reset() {
      bits.reset();
      ember = 0;
      sea.group.visible = blade.visible = false;
      arc.mesh.visible = false;
      for (const m of marks) { m.mesh.visible = false; m.id = null; }
      for (const w of winds) w.visible = false;
      slash.reset();
    },
    leaves(spots, fx, fz) {
      for (const [x, z] of spots.slice(0, 46)) {
        const y = ground(x, z);
        if (y === null) continue;
        const g = rand(.75, 1.25), dry = Math.random() < .25;
        bits.add('leaf', x, y + rand(.15, .6), z, {
          vx: fx * rand(1, 3.4) + rand(-1.4, 1.4), vy: rand(1.4, 4.2), vz: fz * rand(1, 3.4) + rand(-1.4, 1.4), size: rand(.16, .34), long: .26, life: rand(.7, 1.5),
          color: dry ? [.60 * g, .48 * g, .16 * g] : [GREEN[0] * g, GREEN[1] * g, GREEN[2] * g], fall: 5.4, drag: 2.0, spin: rand(-11, 11), flip: rand(5, 14), floor: y + .04
        });
      }
    },
    event(e, run) {
      const y = e.x === undefined ? 0 : ground(e.x, e.z) ?? run.hero.y;
      switch (e.type) {
        case 'swing': {
          const u = arc.uniforms, way = e.index === 1 ? -1 : 1;
          u.uT.value = 0; u.uHalf.value = e.half * 1.12; u.uReach.value = e.reach * .96; u.uTilt.value = SWING_TILT[e.index];
          u.uFlame.value = e.fire ? 1 : 0;
          u.uColor.value.set(run.cards.includes('ember') ? 0xff7a2c : 0xffd27a);
          arc.long = e.index === 2 ? .30 : .21;
          arc.mesh.scale.set(way, 1, 1);
          arc.mesh.rotation.y = Math.atan2(e.fx, e.fz);
          arc.mesh.visible = true;
          const pose = bladePoses.get(run.hero);
          if (e.fire && pose) sparks(pose.tip.x, pose.tip.y, pose.tip.z, 7, GOLD, 3.4, e.fx, e.fz);
          break;
        }
        case 'hit': {
          const big = e.index === 2, high = y + (e.enemyType === 'warden' ? 1.6 : e.enemyType === 'blob' ? .45 : .9);
          if (e.fire && (e.enemyType === 'shade' || e.enemyType === 'shadow')) {
            for (const foe of run.enemies) if (foe.id === e.id) { fireCuts.set(foe, e); break; }
            sparks(e.x, high, e.z, big ? 14 : 8, GOLD, 5.4, e.fx, e.fz);
            break;
          }
          sparks(e.x, high, e.z, big ? 18 : 10, PALE, big ? 8 : 5.5, e.fx, e.fz);
          bits.add('star', e.x, high, e.z, { size: big ? 2.1 : 1.35, life: .13, color: PALE, turn: rand(1.5) });
          if (e.enemyType === 'blob') burst(7, a => bits.add('dust', e.x, high, e.z, { vx: Math.cos(a) * 2.2 + e.fx * 2, vy: rand(1, 3), vz: Math.sin(a) * 2.2 + e.fz * 2, size: rand(.10, .22), life: .5, color: [.40, .13, .42], alpha: .95, fall: 10, drag: 1 }));
          else if (e.enemyType !== 'raider') burst(6, a => bits.add('leaf', e.x, high, e.z, { vx: Math.cos(a) * 2.6, vy: rand(1, 3.4), vz: Math.sin(a) * 2.6, size: rand(.08, .2), long: .9, life: .7, color: [.46, .40, .34], fall: 12, spin: rand(-9, 9), floor: y + .04 }));
          break;
        }
        case 'kill':
          if (e.enemyType === 'shade') { dust(e.x, y + 1, e.z, 8, 1.3, .55, SMOKE); break; }
          dust(e.x, y + .3, e.z, 9, 2.4, .6, e.enemyType === 'blob' ? [.42, .20, .46] : DUST); sparks(e.x, y + .6, e.z, 12, GOLD, 4); break;
        case 'dash': dust(e.x, y, e.z, 5, 1.2, .32); break;
        case 'dashHit': sparks(e.x, y + .8, e.z, 14, [.8, .95, 1], 7); break;
        case 'windHit': sparks(e.x, y + .8, e.z, 10, PALE, 6); break;
        case 'hurt': sparks(e.x, y + .9, e.z, 10, CORAL, 5, e.fx, e.fz); break;
        case 'strike':
          if (e.enemyType === 'warden' && e.move !== 'stones') { dust(e.x, y, e.z, 22, e.move === 'slam' ? 6.5 : 5, .9); this.stones(e.x, y, e.z, 12); }
          else if (e.enemyType === 'blob') dust(e.x, y, e.z, 7, 2.4, .35);
          break;
        case 'stone': this.stones(e.x, y, e.z, 16); dust(e.x, y, e.z, 12, 2.8, .7); slash.pillar(e.x, y, e.z); break;
        case 'crash': dust(e.x, y, e.z, 16, 3.4, .8); this.stones(e.x, y, e.z, 10); break;
        case 'spawn': if (e.enemyType !== 'shade') dust(e.x, y, e.z, 9, 1.8, .5); break;
        case 'crumble': {
          const north = e.z - .65, height = ground(e.x, north) ?? stage.floor(e.x, north);   // the stairs there may be gone already
          dust(e.x, height, e.z, 10, 3.6, .55, SLATE);
          for (let i = 0; i < 6; i++) bits.add('crumb', e.x + rand(-3.3, 3.3), height, e.z, {
            vx: rand(-.9, .9), vy: rand(-.6, .9), vz: rand(.3, 2), size: rand(.14, .37), life: rand(.65, 1.1), color: SLATE, fall: 12, spin: rand(-9, 9)
          });
          break;
        }
        case 'land':
          heroCues.set(run.hero, e);
          if (e.hard) burst(12, a => bits.add('dust', e.x + Math.cos(a) * .35, y + .08, e.z + Math.sin(a) * .35, {
            vx: Math.cos(a) * 2.4, vz: Math.sin(a) * 2.4, vy: .24, size: .26, grow: 1.5, life: .36, color: SLATE, alpha: .6, drag: 3
          }));
          break;
        case 'back': heroCues.set(run.hero, e); break;
        case 'fell': dust(e.x, y, e.z, 7, 1.8, .36, SLATE); break;
        case 'broken': {
          const h = run.hero, pose = bladePoses.get(h);
          bladeAge = 0;
          blade.visible = true;
          if (pose) { blade.position.copy(pose.light); blade.quaternion.copy(pose.rotation); }
          else { blade.position.set(h.x, h.y + 1.05, h.z); blade.rotation.set(0, Math.atan2(h.fx, h.fz), -.4); }
          bladeVelocity.set(h.fx * 3.4, 4.8, h.fz * 3.4);
          sparks(blade.position.x, blade.position.y, blade.position.z, 24, GOLD, 6);
          shared.uFire.value.w = 0;
          break;
        }
        case 'sea':
          sea.group.visible = true;
          sea.group.position.set(e.x, stage.sea + .08, e.z);
          sea.age.value = 0;
          burst(20, a => bits.add('dust', e.x, stage.sea + .18, e.z, {
            vx: Math.cos(a) * rand(1, 3), vy: rand(2.7, 7), vz: Math.sin(a) * rand(1, 3), size: rand(.13, .32), grow: .65, life: rand(.4, .85), color: FOAM, fall: 12
          }));
          break;
        case 'heal': { const h = run.hero, hy = h.y; burst(12, a => bits.add('spark', h.x + Math.cos(a) * .5, hy + rand(.2, 1), h.z + Math.sin(a) * .5, { vy: rand(.8, 2), size: .16, life: rand(.4, .9), color: [1, .50, .36] })); break; }
      }
    },
    stones(x, y, z, n) {
      burst(n, a => { const s = rand(1.4, 4.6); bits.add('leaf', x + Math.cos(a) * .6, y + .1, z + Math.sin(a) * .6, { vx: Math.cos(a) * s, vy: rand(2.4, 6.4), vz: Math.sin(a) * s, size: rand(.12, .32), long: .85, life: rand(.7, 1.2), color: [.50, .42, .36], fall: 15, drag: .6, spin: rand(-9, 9), floor: y + .05 }); });
    },
    update(run, { mix, hero, dt, tall }) {
      for (let i = 0; i < marks.length; i++) {
        const m = marks[i], mark = run.marks[i];
        m.mesh.visible = !!mark;
        if (!mark) { m.id = null; continue; }
        const u = m.uniforms, t = (mark.t + mix) / mark.total;
        u.uKind.value = mark.low ? 3 : mark.forced ? 4 : mark.kind === 'circle' ? 0 : mark.kind === 'sector' ? 1 : 2;
        u.uSize.value.set(mark.kind === 'line' ? mark.length : mark.r, mark.width ?? 0);
        u.uHalf.value = mark.half ?? 0;
        // The low wave meets the hero 8 ticks before it lands: a jump started then is above its reach (.35 m) in time.
        u.uFill.value = Math.min(1, mark.low ? t / (1 - 8 / mark.total) : t);
        u.uAlpha.value = Math.min(1, mark.t / 6) * (t > 1 ? .55 : 1);
        const x = mark.forced ? hero.x : mark.x, z = mark.forced ? hero.z : mark.z;
        // The crest meets the edge of the hero's body; it eases after him so a dash does not make it leap.
        const meet = mark.low ? Math.min(1, Math.max(.12, (Math.hypot(hero.x - x, hero.z - z) - .35) / mark.r)) : 1;
        u.uMeet.value = m.id !== mark.id ? meet : u.uMeet.value + (meet - u.uMeet.value) * Math.min(1, dt * 8);
        const yaw = Math.atan2(mark.fx ?? 0, mark.fz ?? 1);
        if (m.id !== mark.id || m.mesh.position.x !== x || m.mesh.position.z !== z || m.mesh.rotation.y !== yaw) {
          m.id = mark.id;
          m.mesh.position.set(x, 0, z);
          m.mesh.rotation.y = yaw;
          placeMark(m, stage, mark, x, z);
        }
      }
      for (let i = 0; i < winds.length; i++) {
        const w = winds[i], p = run.projectiles[i];
        w.visible = !!p;
        if (!p) continue;
        w.position.set(p.x, (ground(p.x, p.z) ?? hero.y) + .85, p.z);
        w.rotation.y = Math.atan2(p.fx, p.fz);
        if (dt > 0 && Math.random() < .5) {
          windBit.vx = p.fx * 3; windBit.vz = p.fz * 3;
          bits.add('spark', p.x + rand(-.7, .7), w.position.y, p.z + rand(-.7, .7), windBit);
        }
      }
      if (arc.mesh.visible) {
        arc.mesh.position.copy(hero);
        arc.uniforms.uT.value += dt / arc.long;
        arc.mesh.visible = arc.uniforms.uT.value < 1;
      }
      motes.material.uniforms.uScale.value = tall;
      if (blade.visible) {
        bladeAge += dt;
        blade.position.addScaledVector(bladeVelocity, dt);
        bladeVelocity.y -= dt * 12;
        blade.rotateX(dt * 10); blade.rotateZ(dt * 6);
        blade.visible = bladeAge < .65;
      }
      if (sea.group.visible) {
        const t = sea.age.value += dt / 1.4;
        sea.group.visible = t < 1;
        sea.column.uniforms.uPower.value = Math.min(1, t * 18) * Math.max(0, 1 - t * 3.2) * 2.5;
        sea.column.uniforms.uSize.value.y = 1.5 + 3.2 * Math.min(1, t * 6);
      }
      const fire = shared.uFire.value, h = run.hero;
      if (fire.w > 0 && dt > 0 && (h.state === 'strike' || Math.hypot(h.vx, h.vz) > .5)) {
        ember += dt * (h.state === 'strike' ? 39 : 23);
        while (ember >= 1) {
          ember--;
          emberBit.vx = rand(-.8, .8) - h.vx * .28; emberBit.vy = rand(.65, 2.15); emberBit.vz = rand(-.8, .8) - h.vz * .28;
          emberBit.size = rand(.05, .11); emberBit.life = rand(.18, .37);
          bits.add('spark', fire.x, fire.y, fire.z, emberBit);
        }
      } else ember = 0;
    },
    finish(dt) {
      slash.update(dt);
      bits.update(dt);
    }
  };
  return effects;
}

// Ground waves: a ring that runs out, and a tooth of stone that breaks through.
function makeSlash() {
  const group = new THREE.Group(), teeth = [];
  const geometry = new THREE.ConeGeometry(.55, 1.9, 5, 1).translate(0, .75, 0);
  const colors = new Float32Array(geometry.attributes.position.count * 4);
  for (let i = 0; i < colors.length; i += 4) colors.set([.9, .4, 0, .9], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const material = stone({ moss: 0 });
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(geometry, material);
    m.visible = false;
    m.castShadow = true;
    group.add(m);
    teeth.push({ m, t: 9 });
  }
  let next = 0;
  return {
    mesh: group, teeth,
    reset() { for (const o of teeth) { o.t = 9; o.m.visible = false; } },
    pillar(x, y, z) { const t = teeth[next++ % teeth.length]; t.t = 0; t.y = y; t.m.position.set(x, y, z); t.m.rotation.y = rand(6); },
    update(dt) {
      for (const o of teeth) {
        o.t += dt;
        const up = o.t < .08 ? o.t / .08 : o.t < .5 ? 1 : Math.max(0, 1 - (o.t - .5) / .3);
        o.m.visible = o.t < .8;
        if (o.m.visible) o.m.position.y = o.y - (1 - up) * 1.9;
      }
    }
  };
}
