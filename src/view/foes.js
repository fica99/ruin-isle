// How enemies look and move. The sim says what they do and when; here that becomes a pose you can read.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stone, toon, shared } from './light.js';
import { bonesOf, shape, soften } from './hero.js';
import { smoothstep } from '../geometry.js';
import { fireCuts } from './effects.js';

const ease = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-rate * dt));
const lerp = (a, b, t) => a + (b - a) * t;
const out = t => 1 - (1 - t) ** 3;
const burnHead = 'uniform float uBurn; uniform float uGone;\n';
const burn = /* glsl */`
outgoingLight += vec3(1.8, .62, .12) * uBurn * smoothstep(.45, .8, vnoise(vAt.xy * 5. + vec2(0., -uTime * 3.)) );
float gone = vnoise(vAt.xy * 7. + vAt.z * 5.); if (gone < uGone) discard; outgoingLight += vec3(2.4, 1.6, .6) * smoothstep(uGone + .12, uGone, gone) * step(.001, uGone);`;
const life = () => ({ uBurn: { value: 0 }, uGone: { value: 0 } });

function makeBlob() {
  const group = new THREE.Group(), body = new THREE.Group(), uniforms = { ...life(), uSquash: { value: 0 } };
  const shell = new THREE.SphereGeometry(1, 30, 20), p = shell.attributes.position;
  // A drop: flat foot, full belly, a curl on top.
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = Math.max(0, y), low = Math.max(0, -y);
    const k = 1 + low * .18 - up * up * .20;
    p.setXYZ(i, x * k + up ** 5 * .16, (y < 0 ? y * .62 : y * (.88 + up ** 6 * .42)) + .62, z * k - up ** 5 * .10);
  }
  shell.computeVertexNormals();
  const skin = toon({
    key: 'blob', head: burnHead, uniforms, color: 0x8a3f8f,
    vertex: 'transformed.xz *= 1. + .035 * sin(uTime * 5. + transformed.y * 5.); ',
    albedo: /* glsl */`
float low = smoothstep(1.5, .1, vAt.y - vFoot);
diffuseColor.rgb = mix(vec3(.50, .20, .52), vec3(.20, .07, .30), low);
float spots = smoothstep(.62, .70, vnoise(vAt.xz * 5. + vAt.y * 3.)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.66, .36, .60), spots * .5);`,
    after: /* glsl */`
float edge = 1. - max(dot(n, v), 0.);
outgoingLight += vec3(1.0, .34, .62) * pow(max(dot(-v, uSun), 0.) * .6 + .4, 2.) * pow(edge, 1.6) * .55;       // light comes through the jelly
outgoingLight += (uSunlight * vec3(1.5 / 1.42, 1.2 / 1.06, 1.1 / .68)) * smoothstep(.965, .985, dot(n, normalize(uSun + v * .9)));
` + burn,
    vertexHead: 'varying float vFoot;\n'
  });
  const compile = skin.onBeforeCompile;
  skin.onBeforeCompile = s => { compile(s); s.fragmentShader = 'varying float vFoot;\n' + s.fragmentShader; s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFoot = modelMatrix[3].y;'); };
  const ball = new THREE.Mesh(shell, skin);
  ball.scale.setScalar(.46);
  ball.castShadow = ball.receiveShadow = true;
  body.add(ball);
  const ink = toon({ key: 'ink', color: 0x1b1026 }), white = toon({ key: 'white', color: 0xffe9c9, after: 'outgoingLight *= 1.15;' });
  const eyes = [-1, 1].map(s => {
    const eye = new THREE.Group(), a = new THREE.Mesh(new THREE.SphereGeometry(.088, 14, 10), white), b = new THREE.Mesh(new THREE.SphereGeometry(.052, 12, 8), ink);
    a.scale.set(.9, 1.15, .5);
    b.position.set(0, -.005, .03);
    b.scale.set(.9, 1.15, .6);
    eye.add(a, b);
    eye.position.set(s * .15, .40, .385);
    eye.rotation.y = s * .30;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(.2, .07, .09), skin);
    lid.position.set(0, .082, .03);
    lid.rotation.z = s * .42;
    eye.add(lid);
    body.add(eye);
    return eye;
  });
  group.add(body);
  let hop = 0, sit = 0, wide = 0;
  return {
    group, materials: [skin],
    update(e, dt, t) {
      const k = e.stateTicks ? Math.min(1, t / e.stateTicks) : 0;
      let squash = Math.sin(shared.uTime.value * 2.4 + e.id) * .04, up = 0, tip = 0;
      const pace = Math.hypot(e.x - e.px, e.z - e.pz) * 60;
      if (e.state === 'move' && pace > .4) {
        hop = (hop + dt * 2.5) % 1;
        up = Math.sin(hop * Math.PI) * .42;
        squash += hop < .12 ? lerp(.30, 0, hop / .12) : hop > .88 ? lerp(0, .30, (hop - .88) / .12) : -.16 * Math.sin(hop * Math.PI);
      } else if (e.state === 'tell') {
        squash = out(Math.min(1, k * 1.3)) * .46 + Math.sin(t * 1.5) * .025 * k;
        tip = -.16 * k;
      } else if (e.state === 'strike') squash = -.30;
      else if (e.state === 'recover') squash = t < 10 ? lerp(.52, 0, t / 10) : Math.sin((t - 10) * .5) * .10 * Math.exp(-(t - 10) * .12);
      else if (e.state === 'flinch') { squash = -.22 * Math.sin(k * Math.PI); tip = -.4 * (1 - k); }
      else if (e.state === 'sleep') squash = .10 + Math.sin(shared.uTime.value * 1.6 + e.id) * .06;
      else if (e.state === 'spawn') { squash = lerp(-.5, 0, out(k)); up = -(1 - out(k)) * .9; }
      else if (e.state === 'dead') squash = .7 * out(Math.min(1, k * 2));
      sit = ease(sit, squash, 30, dt);
      wide = 1 + sit * .62;
      body.scale.set(wide, 1 - sit, wide);
      body.position.y = up;
      body.rotation.x = tip;
      const blink = e.state === 'sleep' ? .16 : Math.sin(shared.uTime.value * .9 + e.id * 2) > .985 ? .1 : e.state === 'tell' ? 1.25 : 1;
      for (const eye of eyes) eye.scale.y = ease(eye.scale.y, blink, 22, dt);
      // The jump of the lunge itself.
      if (e.state === 'tell' && k > .80) body.position.y = Math.sin((k - .80) / .20 * Math.PI) * .75;
    },
    uniforms
  };
}

const RAIDER_SHAPE = { leg: .96, legs: 1.42, arm: .95, arms: 1.22, body: .84, tall: 1.05, head: .74 };
const SHADE_HEAD = burnHead + `
uniform vec3 uFoot;
uniform vec4 uCuts[3];
uniform float uRising;
`;
const SHADE_VERTEX = `
transformed.x += sin(transformed.y * 14. - uTime * 6.) * uGone * .23;
transformed.y += uGone * (.80 + .65 * vnoise(position.xy * 6.));
`;
const SHADE_CLIP = `
vec3 q = vAt - uFoot;
float smoke = vnoise(q.xz * 4. + vec2(q.y * 4.8, -uTime * 1.65));
float edge = 1. - abs(dot(n,v));
if (q.y < (smoke - .13) * uRising * .31 || smoke < uGone * .94 + smoothstep(.71, 1., edge) * .21) discard;
`;
const SHADE_LIGHT = `
outgoingLight = (outgoingLight - glow) * .4 + glow;
outgoingLight += vec3(.12, .09, .26) * pow(edge, 2.) * (.25 + smoke * .7);
for (int i = 0; i < 3; ++i) {
  vec4 cut = uCuts[i];
  float h = q.y - cut.x;
  float across = dot(q.xz, cut.yz);
  float vein = abs(h - across * .64 + (smoke - .5) * .06);
  outgoingLight += vec3(2., .48, .053) * (1. - smoothstep(.012, .068, vein)) * smoothstep(.75, .23, abs(across)) * cut.w;
}
outgoingLight += vec3(.21, .032, .075) * uBurn * smoke;
`;

function makeSmokePool() {
  const power = { value: 0 };
  const material = toon({ key: 'shade-pool', head: 'uniform float uPower; varying vec2 vPool;',
    uniforms: { uPower: power }, vertex: 'vPool = position.xz;',
    albedo: `
float radius = length(vPool), wisps = vnoise(vPool * 7. - uTime * .65);
float skin = uPower * (1. - smoothstep(.42, 1.26, radius));
if (wisps * .72 + hash1(gl_FragCoord.xy) * .2 > skin) discard;
diffuseColor.rgb = vec3(.077, .056, .115) * (.65 + .75 * wisps);
glow = vec3(.13, .14, .23) * smoothstep(.49,.8,wisps) * skin * .65;` });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1.26, 40).rotateX(-Math.PI / 2), material);
  mesh.position.y = .065;
  return { mesh, power };
}

function makeWisps(bones, uniforms) {
  const at = [], index = [];
  for (let w = 0; w < 5; w++) {
    const side = w % 2 ? -1 : 1, x = side * (.18 + w * .025), start = at.length / 3;
    for (let j = 0; j <= 8; j++) {
      const t = j / 8, y = t * (.42 + .075 * w), z = -.10 - t * (.13 + w * .027);
      const mid = x + side * t * .12, width = .083 * (1 - t) + .005;
      at.push(mid - width, y, z, mid + width, y, z);
      if (j) { const i = start + j * 2; index.push(i - 2, i, i - 1, i, i + 1, i - 1); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, toon({ key: 'shade-wisp', side: THREE.DoubleSide, head: SHADE_HEAD, uniforms,
    vertex: SHADE_VERTEX + `
transformed.x += position.y * sin(uTime * 5. - position.y * 11. + position.z * 13.) * .43;
transformed.z += position.y * cos(uTime * 3.8 - position.y * 13.) * .48;`,
    albedo: SHADE_CLIP + 'if (smoke < .30) discard; diffuseColor.rgb = vec3(.12,.095,.21) * smoke;',
    after: SHADE_LIGHT }));
  mesh.frustumCulled = false;
  bones.chest.add(mesh);
}

function makeRaider(source, parts, shade = false) {
  const group = new THREE.Group(), inner = new THREE.Group(), model = clone(source.scene), uniforms = life();
  const cuts = shade ? Array.from({ length: 3 }, () => new THREE.Vector4()) : null;
  if (shade) Object.assign(uniforms, { uFoot: { value: group.position }, uRising: { value: 0 }, uCuts: { value: cuts } });
  const skin = shade ? toon({ key: 'shade', head: SHADE_HEAD, uniforms, vertex: SHADE_VERTEX,
    albedo: SHADE_CLIP + 'diffuseColor.rgb = mix(vec3(.035, .025, .067), vec3(.135, .105, .24), smoke);',
    after: SHADE_LIGHT }) : toon({ key: 'raider', head: burnHead, uniforms, after: burn, map: source.map,
    albedo: 'float lichen = vnoise(vAt.xy * 6. + vAt.z * 4.); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.22, .27, .09), smoothstep(.60, .78, lichen) * smoothstep(-.2, .6, n.y) * .8);' });
  const eye = shade ? toon({ key: 'shade-eye', head: SHADE_HEAD + 'varying vec2 vEye;', uniforms,
    vertex: 'vEye = position.xy;' + SHADE_VERTEX,
    albedo: SHADE_CLIP + 'if (abs(vEye.y - 1.641 - (abs(vEye.x) - .17) * .25) > .023) discard;',
    after: 'outgoingLight = vec3(2.3, .48, .085);' }) :
    toon({ key: 'ember', color: 0xff7a3c, after: 'outgoingLight = vec3(2.6, .95, .30);' });
  model.traverse(o => {
    if (!o.isMesh) return;
    o.material = o.name.includes('Eyes') ? eye : skin;
    o.castShadow = !shade;
    o.receiveShadow = true;
    o.frustumCulled = false;
  });
  inner.add(model);
  inner.scale.setScalar(.80);
  group.add(inner);
  const bones = bonesOf(model);
  const blade = shade ? stone({ key: 'shade-blade', moss: 0, head: SHADE_HEAD, uniforms, vertex: SHADE_VERTEX,
    albedo: SHADE_CLIP + 'diffuseColor.rgb = vec3(.033, .025, .055);',
    after: 'outgoingLight += vec3(.74, .18, .048) * vStone.b * (.23 + pow(edge, 2.4));' }) :
    stone({ moss: .8, head: burnHead, uniforms: life(), tint: 0xb9b09c });
  const add = (name, bone, place) => {
    const holder = new THREE.Group(), mesh = parts[name].clone();
    mesh.material = blade;
    mesh.castShadow = !shade;
    mesh.position.sub(new THREE.Vector3(...mesh.userData.origin));
    holder.add(mesh);
    place(holder);
    bones[bone].add(holder);
    return holder;
  };
  add('r_blade', 'handslotr', h => h.scale.setScalar(1.32));
  if (!shade) add('r_mask', 'head', h => { h.position.set(0, .12, 0); h.scale.setScalar(1.14); });
  const pool = shade ? makeSmokePool() : null;
  if (shade) { group.add(pool.mesh); makeWisps(bones, uniforms); }
  const mixer = new THREE.AnimationMixer(model), actions = {};
  for (const clip of source.clips) actions[clip.name] = mixer.clipAction(clip);
  let current = null;
  let cutSlot = 0, lastCut = null;
  const play = (name, fade = .15, once = false) => {
    const next = actions[name];
    if (current === next) return next;
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat);
    next.clampWhenFinished = once;
    next.play();
    if (current) next.crossFadeFrom(current, fade, false);
    return current = next;
  };
  return {
    group, materials: [skin, blade], uniforms,
    reset() {
      if (!shade) return;
      for (const cut of cuts) cut.w = 0;
      cutSlot = 0; lastCut = null;
    },
    update(e, dt, t) {
      const pace = Math.hypot(e.x - e.px, e.z - e.pz) * 60, k = e.stateTicks ? Math.min(1, t / e.stateTicks) : 0;
      let action, speed = 1;
      if (e.state === 'tell' || e.state === 'strike' || (e.state === 'recover' && t < 26)) {
        // Raised slowly and held: the blade hangs still for the last part of the warning, then falls.
        action = play('1H_Melee_Attack_Chop', .12, true);
        const length = action.getClip().duration;
        action.time = (e.state === 'tell' ? .40 * out(Math.min(1, k * 1.7)) : e.state === 'strike' ? .5 : lerp(.5, .95, Math.min(1, t / 26))) * length;
        if (e.state === 'tell' && k > .93) action.time = lerp(.40, .52, (k - .93) / .07) * length;
        speed = 0;
      } else if (e.state === 'spawn' && !shade) { action = play('Skeletons_Awaken_Floor', 0, true); action.time = Math.min(1, k) * action.getClip().duration * .98; speed = 0; }
      else if (e.state === 'dead' && !shade) { action = play('Death_A', .08, true); speed = 1.5; }
      else if (e.state === 'flinch') { action = play('Hit_A', .05, true); speed = 1.6; }
      else if (pace > .3) { action = play('Walking_D_Skeletons', .18); speed = .9 + pace * .22; }
      else action = play('Idle_Combat', .2);
      action.timeScale = speed;
      mixer.update(dt);
      shape(bones, RAIDER_SHAPE);
      inner.position.y = .20;
      inner.rotation.x = e.state === 'tell' ? -.10 * k : e.state === 'strike' || e.state === 'recover' ? .18 * Math.max(0, 1 - t / 30) : 0;
      if (shade) {
        const rising = e.state === 'spawn' ? 1 - smoothstep(0, .94, k) : 0;
        uniforms.uRising.value = rising;
        pool.power.value = e.state === 'spawn' ? Math.min(1, k * 12) * (1 - smoothstep(.50, 1, k)) : 0;
        pool.mesh.visible = pool.power.value > 0;
        inner.position.y -= 2.25 * rising;
        if (e.state === 'dead') inner.position.y += k * k * .95;
        for (const cut of cuts) cut.w = Math.max(0, cut.w - dt / 1.25);
        const hit = fireCuts.get(e);
        if (hit && hit !== lastCut) {
          lastCut = hit;
          cuts[cutSlot++ % cuts.length].set(.98 + .15 * hit.index, hit.fz, -hit.fx, 1);
        }
      }
    }
  };
}

const SHADOW_HEAD = /* glsl */`
uniform vec3 uElbowL, uElbowR, uTipL, uTipR;
uniform vec4 uHoles[4];
uniform float uRise, uOpen, uBend, uHood;
varying vec3 vProfile, vBody;
varying float vPart;
`;

function shadowGeometry() {
  const profile = (points, count) => new THREE.LatheGeometry(points.map(p => new THREE.Vector2(...p)), count);
  const body = profile([[0, -.04], [1.99, .02], [1.92, .13], [1.79, .27], [1.64, .41], [1.44, .56],
    [1.24, .75], [1.12, .96], [1.05, 1.25], [1.06, 1.60], [1.12, 2.0], [1.29, 2.51], [1.43, 3.02],
    [1.57, 3.64], [1.35, 4.02], [.91, 4.29], [.45, 4.45], [0, 4.47]], 48);
  body.scale(1, 1, .70);
  const hood = profile([[0, 3.87], [.67, 4.01], [.97, 4.36], [1.02, 4.73], [.99, 4.99], [.84, 5.33],
    [.61, 5.65], [.37, 5.85], [.15, 6.01], [0, 6.06]], 40);
  const p = hood.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    p.setZ(i, Math.min(.81, z) - smoothstep(5.1, 6.06, y) * .28);
  }
  hood.computeVertexNormals();
  const sleeve = () => profile([[.61, 0], [.59, .10], [.54, .20], [.46, .30], [.38, .40], [.32, .50],
    [.26, .60], [.20, .70], [.15, .80], [.09, .90], [.04, .96], [0, 1]], 20).scale(1, 1, .42);
  const core = new THREE.SphereGeometry(1, 14, 10).scale(.33, .58, .22).translate(0, 2.25, .82);
  const pieces = [body, hood, sleeve(), sleeve(), core];
  for (let i = 0; i < pieces.length; i++) {
    const part = new Float32Array(pieces[i].attributes.position.count).fill(i);
    pieces[i].setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  }
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

function makeShadow() {
  const group = new THREE.Group();
  const uniforms = { ...life(), uElbowL: { value: new THREE.Vector3() }, uElbowR: { value: new THREE.Vector3() },
    uTipL: { value: new THREE.Vector3() }, uTipR: { value: new THREE.Vector3() },
    uHoles: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    uRise: { value: 0 }, uBend: { value: 0 }, uHood: { value: 0 }, uOpen: { value: 0 } };
  const skin = toon({ key: 'shadow', side: THREE.DoubleSide, head: SHADOW_HEAD, vertexHead: 'attribute float aPart;', uniforms,
    vertex: /* glsl */`
vProfile = position;
vPart = aPart;
if (aPart > 1.5 && aPart < 3.5) {
  bool left = aPart < 2.5;
  float s = left ? -1. : 1., t = position.y;
  vec3 shoulder = vec3(s * 1.21, 3.65, .02);
  vec3 elbow = left ? uElbowL : uElbowR, tip = left ? uTipL : uTipR;
  vec3 mid = mix(shoulder, elbow, t), end = mix(elbow, tip, t);
  vec3 d = normalize(end - mid);
  vec3 across = normalize(cross(d, vec3(.12, .17, 1.)));
  transformed = mix(mid, end, t) + across * (position.x + s * .16 * sin(t * 3.14159))
    + cross(d, across) * position.z * mix(1., .45, t);
}
if (aPart > .5 && aPart < 1.5) {
  float peak = smoothstep(4.7, 6.06, transformed.y);
  transformed.x *= mix(1., .79 - peak * .20, uHood);
  transformed.y = mix(transformed.y, 4.26 + (transformed.y - 4.26) * .88 + peak * peak * .38, uHood);
  transformed.z += peak * uHood * .18;
}
float gather = smoothstep(.33, .85, uRise);
float billow = aPart < .5 ? .12 + .54 * (1. - smoothstep(.15, 1.9, transformed.y)) + .32 * (1. - gather)
  : aPart < 1.5 ? .07 + .20 * smoothstep(5.3, 6.06, transformed.y)
  : aPart < 3.5 ? .09 + .21 * smoothstep(.45, 1., position.y) : 0.;
vec2 flow = transformed.xy * 1.4 + vec2(transformed.z * .9, -uTime * .48);
vec2 sheet = vec2(vnoise(flow), vnoise(flow + vec2(13.4, 7.1))) - .5;
transformed.xz += sheet * billow;
transformed.y += (vnoise(flow * .8 + 19.2) - .5) * billow * .45 * smoothstep(.05, .45, transformed.y);
transformed.z += uBend * pow(max(0., transformed.y / 6.), 2.) * 2.7;
// The same cloak starts as a low mound and unfurls from the ground.
transformed.xz *= mix(1.12, 1., gather);
transformed.y *= 1.24 * mix(.18, 1., gather) * mix(1., .72, uOpen);
vBody = transformed;`,
    albedo: /* glsl */`
float gather = smoothstep(.33, .85, uRise);
float form = smoothstep(.33, .76, uRise);
float smoke = fbm(vAt.xy * 1.85 + vec2(vAt.z * 1.17, -uTime * .82));
float seam = vnoise(vProfile.xz * 7. + vProfile.y * 2. - uTime * .39);
if ((vPart > 1.5 && vPart < 3.5) || gather < .95) {
  n = normalize(cross(dFdx(vAt), dFdy(vAt)));
}
if (vBody.y < .015) discard;
float edge = clamp(1. - abs(dot(n, v)), 0., 1.);
float fray = vPart < .5 ? 1. - smoothstep(.03, 1.2, vBody.y / mix(.18, 1., gather))
  : vPart < 1.5 ? smoothstep(5.45, 6.06, vProfile.y)
  : vPart < 3.5 ? smoothstep(.65, 1., vProfile.y) : 0.;
float shred = max(fray * .76, smoothstep(.72, 1., edge) * .36);
if (vPart < .5) shred = max(shred, (1. - form) * .64 * smoothstep(2.3, 4.45, vProfile.y));
else shred = mix(1.1, shred, form);
float coverage = smoothstep(shred - .19, shred + .19, smoke);
if (hash1(floor(gl_FragCoord.xy)) >= coverage) discard;
vec3 cold = mix(vec3(.015, .010, .023), vec3(.024, .018, .040), smoke);
diffuseColor.rgb = cold;
float front = smoothstep(.24, .61, vProfile.z);
float eyesOpen = smoothstep(.80, 1., uRise);
if (vPart > .5 && vPart < 1.5) {
  float cavity = length(vec2(vProfile.x / .78, (vProfile.y - 4.87) / .76));
  float mask = front * (1. - smoothstep(.75, 1.04, cavity));
  diffuseColor.rgb *= 1. - mask * .94;
  float x = abs(vProfile.x) - .36;
  float y = vProfile.y - 4.88 - x * .30;
  float eyes = (1. - smoothstep(.67, 1., abs(x) / .24 + abs(y) / mix(.015, .052, eyesOpen))) * front;
  float inner = (1. - smoothstep(.03, .16, abs(cavity - .87))) * front * (1. - smoothstep(.10, .42, abs(y)));
  glow += (vec3(2.6, .58, .11) * eyes + vec3(.12, .029, .008) * inner) * eyesOpen * mix(1., .24, uOpen);
}
if (vPart < .5 && front > .15) {
  float coal = smoothstep(.38, .68, smoke) * (1. - smoothstep(.45, 1.25, abs(vProfile.y - 2.1)));
  glow += vec3(.16, .035, .006) * coal * front * (1. - smoothstep(.33, .68, uRise));
  float aperture = length(vec2(vProfile.x / .55, (vProfile.y - 2.25) / .83)) + .15 * seam;
  if (aperture < uOpen * .92) discard;
  glow += vec3(1.18, .23, .05) * (1. - smoothstep(.0, .22, abs(aperture - uOpen * .91))) * uOpen;
}
if (vPart > 3.5) {
  if (uOpen < .23) discard;
  glow += vec3(2.1, .69, .13) * uOpen * (.63 + .37 * smoke);
}
if (vPart < .5) for (int i = 0; i < 4; ++i) {
  vec4 hole = uHoles[i];
  vec2 radial = normalize(vProfile.xz + vec2(.0001));
  float gap = length(vec2((1. - dot(radial, hole.xz)) * 3.6, (vProfile.y - hole.y) * .72));
  gap += (seam - .5) * .11;
  if (hole.w > .001 && gap < hole.w * .25) discard;
  glow += vec3(2.05, .48, .07) * hole.w * (1. - smoothstep(.012, .10, abs(gap - hole.w * .25)));
}`,
    // Smoke takes little light: a dark shape against the stone, a cold violet edge, the embers as the brightest thing on it.
    after: 'outgoingLight = (outgoingLight - glow) * .095 + glow + vec3(.045, .025, .10) * pow(edge, 4.5) * (.35 + smoke * .65);'
  });
  const mesh = new THREE.Mesh(shadowGeometry(), skin);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  group.add(mesh);
  const elbowL = uniforms.uElbowL.value, elbowR = uniforms.uElbowR.value;
  const tipL = uniforms.uTipL.value, tipR = uniforms.uTipR.value, holes = uniforms.uHoles.value;
  let focusX = 0, focusZ = 0, cast = null, lastCut = null, cutSlot = 0;
  return {
    group, materials: [skin], uniforms,
    reset() { cast = lastCut = null; cutSlot = 0; for (const hole of holes) hole.w = 0; },
    update(e, dt, tick, run) {
      const k = Math.min(1, tick / (e.stateTicks || 1));
      uniforms.uRise.value = e.state === 'wake' ? Math.min(1, tick / run.tuning.shadow.wake) : 1;
      const tell = e.state === 'tell', strike = e.state === 'strike', recover = e.state === 'recover';
      const attack = tell || strike || recover;
      let bend = 0, hood = 0, open = 0;
      const breathe = Math.sin(shared.uTime.value * 2.4) * .12;
      elbowL.set(-2.1, 2.42, .18); elbowR.set(2.1, 2.42, .18);
      tipL.set(-2.25, .91 + breathe, .8); tipR.set(2.25, .91 - breathe, .8);
      if (tell && cast !== e.cast) {
        cast = e.cast;
        focusX = run.hero.x; focusZ = run.hero.z;
        for (const mark of run.marks) if (mark.cast === cast) { focusX = mark.x; focusZ = mark.z; break; }
      }
      if (attack && e.move === 'slam') {
        const raised = tell ? smoothstep(0, .45, k) * (1 - smoothstep(.90, 1, k)) : 0;
        const down = tell ? smoothstep(.90, 1, k) : strike ? 1 : 1 - smoothstep(8, 41, tick);
        const dx = focusX - e.x, dz = focusZ - e.z;
        const z = Math.min(7, Math.max(1.4, dx * e.fx + dz * e.fz));
        const x = Math.max(-2.2, Math.min(2.2, dx * e.fz - dz * e.fx));
        bend = down * .58 - raised * .15;
        elbowL.set(lerp(-2.1, x - 1.55, down), 2.42 + raised * 2.8 - down * .91, down * z * .58);
        elbowR.set(lerp(2.1, x + 1.55, down), 2.42 + raised * 2.8 - down * .91, down * z * .58);
        tipL.set(lerp(-2.25, x - .93, down), .91 + raised * 5.39 - down * .8, .8 + down * (z - .8));
        tipR.set(lerp(2.25, x + .93, down), .91 + raised * 5.39 - down * .8, .8 + down * (z - .8));
      } else if (attack && e.move === 'sweep') {
        const extend = tell ? smoothstep(0, .31, k) : strike ? 1 : 1 - smoothstep(12, 46, tick);
        const swing = tell ? smoothstep(.74, 1, k) * .72 : strike ? .74 : lerp(.74, 1, smoothstep(0, 14, tick));
        const a = -2.18 + swing * 4.31, length = lerp(2.4, run.tuning.shadow.sweep.reach, extend);
        elbowL.set(Math.sin(a - .37) * length * .60, lerp(2.42, .54, extend), Math.cos(a - .37) * length * .60);
        tipL.set(Math.sin(a) * length, lerp(.91, .28, extend), Math.cos(a) * length);
        tipR.set(lerp(2.25, 2.85, extend), .91 + extend * 2.75, .8 - extend * 1.73);
        bend = extend * .34;
      } else if (attack && e.move === 'last') {
        const finish = 1 - smoothstep(9, 78, tick);
        const reach = tell ? smoothstep(0, .62, k) : strike ? 1 : finish;
        const close = tell ? smoothstep(.48, 1, k) : strike ? 1 : finish;
        const h = run.hero, dx = h.x - e.x, dz = h.z - e.z;
        const x = Math.max(-5, Math.min(5, dx * e.fz - dz * e.fx)), z = Math.max(1.4, dx * e.fx + dz * e.fz);
        bend = reach * 1.18; hood = close;
        const width = lerp(3.25, .31, close), forward = Math.min(z, 7.6);
        elbowL.set(-2.1 - reach, 2.42 + reach * 1.18, forward * reach * .53);
        elbowR.set(2.1 + reach, 2.42 + reach * 1.18, forward * reach * .53);
        tipL.set(lerp(-2.25, x - width, reach), lerp(.91, 2.70 - close * 1.19, reach), lerp(.8, forward + .71, reach));
        tipR.set(lerp(2.25, x + width, reach), lerp(.91, 2.70 - close * 1.19, reach), lerp(.8, forward + .71, reach));
      } else if (e.state === 'tired') {
        open = smoothstep(0, 14, tick) * (1 - smoothstep(e.stateTicks - 13, e.stateTicks, tick));
        bend = open * .61;
        tipL.set(-2.6, .22 + breathe, 1.05); tipR.set(2.6, .22 - breathe, 1.05);
      }
      uniforms.uOpen.value = open;
      uniforms.uBend.value = bend;
      uniforms.uHood.value = hood;
      for (const hole of holes) hole.w = Math.max(0, hole.w - dt / 2.4);
      const hit = fireCuts.get(e);
      if (hit && hit !== lastCut) {
        lastCut = hit;
        const c = Math.cos(group.rotation.y), s = Math.sin(group.rotation.y);
        holes[cutSlot++ % holes.length].set(hit.fz * s - hit.fx * c, 1.48 + .27 * hit.index, -hit.fx * s - hit.fz * c, 1);
      }
    }
  };
}

function rig(parts, names, material) {
  const made = {};
  for (const [key, name, parent, at] of names) {
    const holder = new THREE.Group(), mesh = parts[name].clone();
    mesh.material = material;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.sub(new THREE.Vector3(...mesh.userData.origin));
    holder.add(mesh);
    holder.position.set(...at);
    holder.userData.home = holder.position.clone();
    (made[parent] ?? made.root ?? (made.root = new THREE.Group())).add(holder);
    made[key] = holder;
  }
  return made;
}

function makeTusker(parts) {
  const uniforms = life(), heat = { value: .25 };
  const skin = stone({ moss: 1.15, carve: heat, head: burnHead, uniforms, after: burn, tint: 0xd8c3b4,
    albedo: 'diffuseColor.rgb = mix(diffuseColor.rgb, vStone.g < .05 ? vec3(.23, .14, .11) : vStone.g > .95 ? vec3(.93, .84, .66) : diffuseColor.rgb, step(vStone.g, .05) + step(.95, vStone.g));' });
  const r = rig(parts, [
    ['body', 't_body', 'root', [0, .86, 0]], ['head', 't_head', 'body', [0, .08, .62]],
    ['fl', 't_leg', 'body', [.30, -.28, .40]], ['fr', 't_leg', 'body', [-.30, -.28, .40]], ['bl', 't_leg', 'body', [.28, -.28, -.48]], ['br', 't_leg', 'body', [-.28, -.28, -.48]]
  ], skin);
  const group = new THREE.Group();
  group.add(r.root);
  r.root.scale.setScalar(1.12);
  const legs = [r.fl, r.fr, r.bl, r.br], leg = [0, 0, 0, 0];
  let stride = 0, low = 0, tilt = 0, shakeHead = 0;
  return {
    group, materials: [skin], uniforms,
    update(e, dt, t) {
      const pace = Math.hypot(e.x - e.px, e.z - e.pz) * 60, k = e.stateTicks ? Math.min(1, t / e.stateTicks) : 0, time = shared.uTime.value;
      stride += dt * (e.state === 'strike' ? 26 : pace * 3.4);
      const swing = e.state === 'strike' ? .95 : Math.min(.6, pace * .25);
      leg[0] = leg[3] = Math.sin(stride) * swing;
      leg[1] = leg[2] = -leg[0];
      let down = 0, nose = 0, roll = 0;
      if (e.state === 'tell') { down = -.13; nose = .42 * out(Math.min(1, k * 2)); leg[0] = Math.sin(t * .42) * .9 * (k > .15 ? 1 : 0); leg[1] = 0; leg[2] = leg[3] = .35; tilt = ease(tilt, .10 - k * .16, 10, dt); }
      else if (e.state === 'strike') { nose = .34; down = Math.abs(Math.sin(stride)) * .12; tilt = ease(tilt, .06, 10, dt); }
      else if (e.state === 'dizzy') { roll = Math.sin(time * 5) * .12; nose = .25 + Math.sin(time * 6.5) * .16; down = -.10; tilt = ease(tilt, 0, 6, dt); }
      else if (e.state === 'spawn') down = -(1 - out(k)) * 1.6;
      else if (e.state === 'dead') { roll = 1.35 * out(Math.min(1, k * 1.8)); down = -.32 * out(Math.min(1, k * 1.8)); }
      else tilt = ease(tilt, 0, 6, dt);
      low = ease(low, down, 18, dt);
      shakeHead = ease(shakeHead, nose, 14, dt);
      r.body.position.y = r.body.userData.home.y + low + Math.sin(time * 2.6) * .015;
      r.body.rotation.set(tilt, 0, roll);
      r.head.rotation.set(shakeHead, e.state === 'dizzy' ? Math.sin(time * 4.4) * .35 : 0, 0);
      for (let i = 0; i < legs.length; i++) legs[i].rotation.x = ease(legs[i].rotation.x, leg[i], 22, dt);
      heat.value = ease(heat.value, e.state === 'tell' ? .5 + k * 1.2 : e.state === 'strike' ? 1.7 : .3, 10, dt);
    }
  };
}

export function makeWarden(parts) {
  const uniforms = life(), carve = { value: 0 }, core = { value: 0 };
  const skin = stone({ moss: 1, carve, head: burnHead, uniforms, after: burn, tint: 0x9c8a86 });
  const heart = toon({ key: 'core', color: 0xffa63a, head: 'uniform float uCore;\n', uniforms: { uCore: core }, after: 'float c = pow(max(dot(n, v), 0.), 1.4); outgoingLight = mix(vec3(.16, .09, .06), vec3(2.1, .98, .25) + vec3(1.4, 1.1, .6) * c, uCore);' });
  const r = rig(parts, [
    ['hips', 'w_hips', 'root', [0, 1.72, 0]], ['chest', 'w_chest', 'hips', [0, .22, 0]], ['core', 'w_core', 'chest', [0, .84, .16]], ['head', 'w_head', 'chest', [0, 1.66, .12]],
    ['ar', 'w_upper_r', 'chest', [-1.10, 1.12, 0]], ['fr', 'w_fore_r', 'ar', [-.12, -.82, 0]], ['al', 'w_upper_l', 'chest', [1.10, 1.12, 0]], ['fl', 'w_fore_l', 'al', [.12, -.82, 0]],
    ['lr', 'w_leg_r', 'hips', [-.38, -.16, 0]], ['ll', 'w_leg_l', 'hips', [.38, -.16, 0]]
  ], skin);
  r.core.children[0].material = heart;
  const group = new THREE.Group();
  group.add(r.root);
  r.root.scale.setScalar(.92);
  // Every joint eases to a pose: [hips y, hips rx, hips ry, chest rx, chest ry, head rx, ar rx, ar rz, fr rx, al rx, al rz, fl rx, lr rx, ll rx]
  const REST = [0, .04, 0, .06, 0, .05, .10, -.14, -.25, .10, .14, -.25, 0, 0];
  const P = {
    sit: [-.86, .12, 0, .34, 0, .42, .20, -.05, -.75, .20, .05, -.75, -1.45, -1.45],
    up: [.05, -.12, 0, -.28, 0, -.18, -2.65, -.12, -.40, -2.65, .12, -.40, -.1, .1],
    down: [-.42, .34, 0, .55, 0, .10, -1.05, .10, -.05, -1.05, -.10, -.05, -.55, -.35],
    wind: [-.10, .05, -.65, .05, -.95, .0, -.55, -1.20, -.35, -.35, .55, -.9, -.2, .25],
    swept: [-.20, .12, .60, .16, 1.05, .0, -.75, -.60, -.15, -.55, 1.10, -.3, .3, -.25],
    lift: [.02, -.08, 0, -.16, 0, -.2, -2.2, -.5, -.8, -.1, .45, -.4, 0, 0],
    pound: [-.50, .42, 0, .50, 0, .05, -1.35, -.02, .0, -.2, .55, -.6, -.65, -.25],
    tired: [-.55, .30, 0, .62, 0, .62, -.28, -.10, -.30, -.28, .10, -.30, -.75, -.55],
    fall: [-1.20, .55, .1, .75, 0, .75, -.5, -.6, -.4, -.5, .6, -.4, -1.5, -1.2]
  };
  const now = P.sit.slice(), goal = P.sit.slice();
  const set = (pose, k = 1, from = REST) => { for (let i = 0; i < goal.length; i++) goal[i] = lerp(from[i], pose[i], k); };
  let walk = 0, rate = 9;
  return {
    group, materials: [skin], uniforms,
    update(e, dt, t) {
      const k = e.stateTicks ? Math.min(1, t / e.stateTicks) : 0, time = shared.uTime.value, pace = Math.hypot(e.x - e.px, e.z - e.pz) * 60;
      rate = 9;
      let tremble = 0, open = .10, eyes = .9;
      if (e.state === 'wake') { set(P.sit, 1 - smoothstep(.35, .95, k)); rate = 6; tremble = k < .55 ? .022 : .008; eyes = smoothstep(.15, .5, k); open = eyes * .6; if (k > .72) set(P.up, .55 * Math.sin((k - .72) / .28 * Math.PI)); }
      else if (e.state === 'tell' && e.move === 'slam') { set(P.up, out(Math.min(1, k * 1.5))); if (k > .90) { set(P.down); rate = 40; } else tremble = k * .012; }
      else if (e.state === 'tell' && e.move === 'sweep') { set(P.wind, out(Math.min(1, k * 1.5))); if (k > .90) { set(P.swept); rate = 34; } }
      else if (e.state === 'tell') { set(P.lift, out(Math.min(1, k * 1.5))); if (k > .90) { set(P.pound); rate = 40; } }
      else if (e.state === 'strike') { set(e.move === 'sweep' ? P.swept : e.move === 'slam' ? P.down : P.pound); rate = 30; }
      else if (e.state === 'recover') { const p = e.move === 'sweep' ? P.swept : e.move === 'slam' ? P.down : P.pound; set(p, 1 - smoothstep(.35, 1, k)); }
      else if (e.state === 'tired') { set(P.tired); goal[3] += Math.sin(time * 5.2) * .07; open = 1; eyes = .25; rate = 7; }
      else if (e.state === 'dead') { set(P.fall); rate = 6; open = 1 - k; eyes = 0; tremble = .02 * (1 - k); }
      else {
        set(REST);
        walk += dt * pace * 2.6;
        const s = Math.sin(walk), w = Math.min(1, pace / 1.5);
        goal[12] = s * .55 * w; goal[13] = -s * .55 * w; goal[6] += -s * .35 * w; goal[9] += s * .35 * w; goal[0] = Math.abs(Math.cos(walk)) * .07 * w; goal[2] = s * .10 * w; goal[4] = -s * .16 * w;
      }
      const a = 1 - Math.exp(-rate * dt);
      for (let i = 0; i < now.length; i++) now[i] += (goal[i] - now[i]) * a;
      const j = tremble ? Math.sin(time * 83) * tremble : 0;
      r.hips.position.y = 1.72 + now[0];
      r.hips.position.x = j;
      r.hips.rotation.set(now[1], now[2], 0);
      r.chest.rotation.set(now[3], now[4], j);
      r.head.rotation.set(now[5], -now[4] * .6, 0);
      r.ar.rotation.set(now[6], 0, now[7]);
      r.fr.rotation.x = now[8];
      r.al.rotation.set(now[9], 0, now[10]);
      r.fl.rotation.x = now[11];
      r.lr.rotation.x = now[12] - now[1];
      r.ll.rotation.x = now[13] - now[1];
      core.value = ease(core.value, open, 9, dt);
      carve.value = ease(carve.value, e.state === 'tired' ? .15 : eyes, 7, dt);
      r.core.scale.setScalar(1 + core.value * .12 * (1 + Math.sin(time * 6)));
    }
  };
}

export async function makeFoes({ kinds, parts, files, clips, ground }, breathe) {
  const group = new THREE.Group(), live = new Map(), spare = {};
  let source;
  if (kinds.raider || kinds.shade) {
    const raider = files.raider, geometries = new Set();
    let map;
    raider.scene.traverse(o => {
      if (o.isMesh) { map ??= o.material.map; geometries.add(o.geometry); }
    });
    for (const geometry of geometries) await soften(geometry, breathe);
    source = { scene: raider.scene, map, clips: [...raider.animations, ...clips.filter(c => ['1H_Melee_Attack_Chop', 'Hit_A', 'Death_A'].includes(c.name))] };
  }
  const meshes = { ...parts };
  for (const file of Object.values(files)) file.scene.traverse(o => { if (o.isMesh) meshes[o.name] ??= o; });
  const make = { blob: makeBlob, raider: () => makeRaider(source, meshes), tusker: () => makeTusker(meshes), warden: () => makeWarden(meshes),
    shade: () => makeRaider(source, meshes, true), shadow: makeShadow };
  function makeBody(type) {
    const f = make[type]();
    f.type = type;
    group.add(f.group);
    return f;
  }
  for (const [type, count] of Object.entries(kinds)) {
    spare[type] = [];
    for (let i = 0; i < count; i++) {
      await breathe();
      const f = makeBody(type);
      f.group.visible = false;
      spare[type].push(f);
    }
  }
  const seen = new Set();
  function park(id, f) {
    f.group.visible = false;
    f.reset?.();
    spare[f.type].push(f);
    live.delete(id);
  }
  return {
    group, live,
    reset() { for (const [id, f] of live) park(id, f); },
    update(run, mix, dt, real) {
      seen.clear();
      for (const e of run.enemies) seen.add(e.id);
      for (const [id, f] of live) if (!seen.has(id)) park(id, f);
      for (const e of run.enemies) {
        let f = live.get(e.id);
        if (!f) {
          f = spare[e.type].pop();
          if (!f) throw new Error(`Foe pool ran out of ${e.type}`);
          f.group.visible = true;
          live.set(e.id, f);
          f.yaw = Math.atan2(e.fx, e.fz);
        }
        const x = lerp(e.px, e.x, mix), z = lerp(e.pz, e.z, mix);
        const goal = Math.atan2(e.fx, e.fz), d = Math.atan2(Math.sin(goal - f.yaw), Math.cos(goal - f.yaw));
        f.yaw += d * (1 - Math.exp(-(e.type === 'warden' ? 7 : 13) * dt));
        f.group.position.set(x, ground(x, z) ?? f.group.position.y, z);
        f.group.rotation.y = f.yaw;
        f.x = x; f.z = z;
        f.update(e, dt, e.stateTick + mix, run);
        f.uniforms.uBurn.value = ease(f.uniforms.uBurn.value, e.burn > 0 ? 1 : 0, 8, dt);
        f.uniforms.uGone.value = e.state === 'dead' ? smoothstep(e.type === 'warden' ? .55 : .35, 1, (e.stateTick + mix) / e.stateTicks) * 1.05 : 0;
        const flash = e.flash < 4 ? (e.type === 'warden' ? .42 : .9) : 0;
        for (const m of f.materials) m.userData.uniforms.uFlash.value = ease(m.userData.uniforms.uFlash.value, flash, flash ? 60 : 20, real);
      }
    }
  };
}
