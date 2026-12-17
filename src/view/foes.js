// How enemies look and move. The sim says what they do and when; here that becomes a pose you can read.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { stone, toon, shared } from './light.js';
import { bonesOf, shape, soften } from './hero.js';
import { smoothstep } from '../geometry.js';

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

function makeRaider(source, parts) {
  const group = new THREE.Group(), inner = new THREE.Group(), model = clone(source.scene), uniforms = life();
  const skin = toon({ key: 'raider', head: burnHead, uniforms, after: burn, map: source.map,
    albedo: 'float lichen = vnoise(vAt.xy * 6. + vAt.z * 4.); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.22, .27, .09), smoothstep(.60, .78, lichen) * smoothstep(-.2, .6, n.y) * .8);' });
  const eye = toon({ key: 'ember', color: 0xff7a3c, after: 'outgoingLight = vec3(2.6, .95, .30);' });
  model.traverse(o => {
    if (!o.isMesh) return;
    o.material = o.name.includes('Eyes') ? eye : skin;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  inner.add(model);
  inner.scale.setScalar(.80);
  group.add(inner);
  const bones = bonesOf(model), worn = stone({ moss: .8, head: burnHead, uniforms: life(), tint: 0xb9b09c });
  const add = (name, bone, place) => {
    const holder = new THREE.Group(), mesh = parts[name].clone();
    mesh.material = worn;
    mesh.castShadow = true;
    mesh.position.sub(new THREE.Vector3(...mesh.userData.origin));
    holder.add(mesh);
    place(holder);
    bones[bone].add(holder);
    return holder;
  };
  add('r_blade', 'handslotr', h => h.scale.setScalar(1.32));
  add('r_mask', 'head', h => { h.position.set(0, .12, 0); h.scale.setScalar(1.14); });
  const mixer = new THREE.AnimationMixer(model), actions = {};
  for (const clip of source.clips) actions[clip.name] = mixer.clipAction(clip);
  let current = null;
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
    group, materials: [skin, worn], uniforms,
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
      } else if (e.state === 'spawn') { action = play('Skeletons_Awaken_Floor', 0, true); action.time = Math.min(1, k) * action.getClip().duration * .98; speed = 0; }
      else if (e.state === 'dead') { action = play('Death_A', .08, true); speed = 1.5; }
      else if (e.state === 'flinch') { action = play('Hit_A', .05, true); speed = 1.6; }
      else if (pace > .3) { action = play('Walking_D_Skeletons', .18); speed = .9 + pace * .22; }
      else action = play('Idle_Combat', .2);
      action.timeScale = speed;
      mixer.update(dt);
      shape(bones, { leg: .96, legs: 1.42, arm: .95, arms: 1.22, body: .84, tall: 1.05, head: .74 });
      inner.position.y = .20;
      inner.rotation.x = e.state === 'tell' ? -.10 * k : e.state === 'strike' || e.state === 'recover' ? .18 * Math.max(0, 1 - t / 30) : 0;
      const sink = e.state === 'spawn' ? 0 : 0;
      group.position.y += sink;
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
  if (kinds.raider || kinds.shade || kinds.shadow) {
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
    // Blockout stand-ins of the temple until their own bodies come.
    shade: () => makeRaider(source, meshes),
    shadow: () => { const f = makeRaider(source, meshes); f.group.children[0].scale.setScalar(3.2); return f; } };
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
        f.update(e, dt, e.stateTick + mix);
        f.uniforms.uBurn.value = ease(f.uniforms.uBurn.value, e.burn > 0 ? 1 : 0, 8, dt);
        f.uniforms.uGone.value = e.state === 'dead' ? smoothstep(e.type === 'warden' ? .55 : .35, 1, (e.stateTick + mix) / e.stateTicks) * 1.05 : 0;
        const flash = e.flash < 4 ? (e.type === 'warden' ? .42 : .9) : 0;
        for (const m of f.materials) m.userData.uniforms.uFlash.value = ease(m.userData.uniforms.uFlash.value, flash, flash ? 60 : 20, real);
      }
    }
  };
}
