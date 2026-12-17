// Puts the picture together: reads the state of the sim, never changes it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AREA, makeWorldTexture, shared, SUN, stone } from './light.js';
import { makeSky } from './sky.js';
import { makeFlowers, makeGrass, makeGround, makeTrees } from './grass.js';
import { makeRuins } from './ruins.js';
import { makeHero } from './hero.js';
import { makeFoes } from './foes.js';
import { makeEffects } from './effects.js';
import { makePost } from './post.js';
import { FLOOR, height } from '../levels/meadow/land.js';

const lerp = (a, b, t) => a + (b - a) * t;
// Grass density, pixel ratio, shadow size. The frame time picks the row.
const QUALITY = [
  { grass: .34, pixels: .8, shadow: 1024, samples: 0, glow: false },
  { grass: .50, pixels: 1, shadow: 1024, samples: 4, glow: true },
  { grass: .74, pixels: 1.25, shadow: 2048, samples: 4, glow: true },
  { grass: 1, pixels: 1.5, shadow: 2048, samples: 4, glow: true }
];

export async function createView(canvas, rig, { quality = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const loader = new GLTFLoader(), load = name => loader.loadAsync(`./${name}.glb`);
  const [ruinsFile, heroFile, raiderFile] = await Promise.all(['ruins', 'hero', 'raider'].map(load));
  makeWorldTexture();
  const texel = shared.uWorld.value.image, data = texel.data;
  const grassAt = (x, z) => {
    const i = Math.floor((x - AREA.x0) * 2), j = Math.floor((z - AREA.z0) * 2);
    return i < 0 || j < 0 || i >= texel.width || j >= texel.height ? 0 : THREE.DataUtils.fromHalfFloat(data[(j * texel.width + i) * 4 + 1]);
  };
  const parts = {};
  ruinsFile.scene.traverse(o => { if (o.isMesh) parts[o.name] = o; });

  const scene = new THREE.Scene(), post = makePost(renderer);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.bias = -.0006;
  sun.shadow.normalBias = .035;
  sun.shadow.radius = 1.6;
  const reach = 30;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 150 });
  scene.add(sun, sun.target);
  const ruins = makeRuins(parts), grass = makeGrass(), effects = makeEffects();
  const hero = makeHero(heroFile, parts.h_blade), foes = makeFoes(parts, raiderFile, heroFile.animations);
  scene.add(makeGround(), grass.group, makeFlowers(grassAt), makeTrees(), ruins.group, hero.group, hero.world, foes.group, effects.group, makeSky(renderer));

  ruins.group.updateMatrixWorld(true);
  ruins.lampAt(0, effects.lamp);

  // A stone tooth of the ground wave wears the same stone as the ruin.
  for (const { m } of effects.slash.teeth) {
    const geometry = m.geometry;
    if (!geometry.attributes.color) geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).map((_, i) => i % 4 === 2 ? 0 : i % 4 === 1 ? .4 : .9), 4));
    m.material = stone({ moss: 0 });
  }

  let level = quality ?? (matchMedia('(pointer: coarse)').matches ? 1 : 2), shown = -1, width = 1, tall = 1;
  function resize() {
    width = canvas.clientWidth || innerWidth;
    tall = canvas.clientHeight || innerHeight;
    const q = QUALITY[level], ratio = Math.min(Math.max(devicePixelRatio, level > 2 ? 1.25 : 1), q.pixels);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, tall, false);
    post.resize(Math.round(width * ratio), Math.round(tall * ratio), q.samples);
    post.setGlow(q.glow);
    if (shown !== level) {
      sun.shadow.mapSize.set(q.shadow, q.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      shown = level;
    }
    rig.resize(width, tall);
    rig.camera.userData.tall = tall * ratio;
  }
  resize();

  /** Draws everything once, also what is hidden or behind you, so shaders and buffers are ready before the first step. */
  async function warm(run) {
    foes.prepare();
    rig.reset(run.hero);
    view.render(run, 1, 0, 0);
    await renderer.compileAsync(scene, rig.camera);
    const before = [];
    scene.traverse(o => { before.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    const empty = before.map(([o]) => o.geometry).filter(g => g?.instanceCount === 0);
    for (const g of empty) g.instanceCount = 1;
    post.render(scene, rig.camera);
    for (const g of empty) g.instanceCount = 0;
    for (const [o, visible, culled] of before) { o.visible = visible; o.frustumCulled = culled; }
    foes.reset();
    // Reading one pixel back waits until the graphics card has really done it.
    const gl = renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  // Two seconds of frames decide, without their three worst: one hitch is not a slow machine.
  // Going up needs ten calm seconds and a pause between fights. A level that was too slow twice is not tried again, so it cannot flicker.
  const slow = matchMedia('(pointer: coarse)').matches ? 34 : 18, falls = QUALITY.map(() => 0);
  let frames = [], sum = 0, calm = 0, settle = 3000;
  const recent = [];
  function measure(ms, fighting) {
    if (ms <= 0) return;
    recent.push(ms);
    if (recent.length > 240) recent.shift();
    if (settle > 0) { settle -= ms; return; }
    frames.push(ms);
    sum += ms;
    if (sum < 2000) return;
    const kept = frames.sort((a, b) => a - b).slice(0, -3), average = kept.reduce((a, b) => a + b, 0) / kept.length;
    frames = [];
    sum = 0;
    if (quality !== null || !kept.length) return;
    if (average > slow && level > 0) { falls[level--]++; calm = 0; settle = 1000; resize(); }
    else if (average > 17.2) calm = 0;
    else if (++calm >= 5 && !fighting && level < QUALITY.length - 1 && falls[level + 1] < 2) { level++; calm = 0; settle = 1000; resize(); }
  }

  const at = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), center = new THREE.Vector3();
  let swipe = 0, time = 0, stats = { calls: 0, triangles: 0 };
  const push = grass.base.uniforms.uPush.value, sweep = grass.base.uniforms.uSwipe.value;
  function place(run, mix, out) {
    const h = run.hero, x = lerp(h.px, h.x, mix), z = lerp(h.pz, h.z, mix);
    return out.set(x, z < 1.4 ? FLOOR : height(x, z), z);
  }
  const view = {
    renderer, rig, scene, effects, hero, foes, ruins, post, grassAt, resize, measure, warm,
    get stats() { return stats; },
    get frame() {
      const sorted = [...recent].sort((a, b) => a - b), pick = p => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
      return { level, p50: pick(.5), p95: pick(.95), p99: pick(.99), calls: stats.calls, triangles: stats.triangles, pixels: renderer.getPixelRatio() };
    },
    reset(run, fresh) {
      foes.reset();
      effects.reset();
      hero.reset();
      if (fresh) { grass.regrow(); settle = 3000; frames = []; sum = 0; }
      place(run, 1, at);
      rig.reset(run.hero);
    },
    event(e, run, calmly) {
      effects.event(e, run);
      const near = e.x === undefined ? 1 : Math.max(0, 1 - Math.hypot(e.x - run.hero.x, e.z - run.hero.z) / 16);
      switch (e.type) {
        case 'swing': {
          effects.leaves(grass.cut(e.x, e.z, e.fx, e.fz, e.reach + .1, e.half, grassAt), e.fx, e.fz);
          swipe = 1;
          sweep.set(e.x, e.z, 1.6, e.index === 1 ? -1 : 1);
          break;
        }
        case 'dashHit': case 'dash': break;
        case 'hit': rig.shake(e.index === 2 ? .42 : .20); rig.kick(e.index === 2 ? .9 : .35); break;
        case 'hurt': hero.hurt(); rig.shake(.6); break;
        case 'strike': if (e.enemyType === 'warden') rig.shake(e.move === 'stones' ? .4 : .75 * near); break;
        case 'stone': rig.shake(.4 * near); break;
        case 'crash': rig.shake(.5 * near); break;
        case 'gate': if (!e.open) rig.shake(.45); break;
        case 'solved': rig.shake(.25); break;
        case 'wake': rig.shake(.5); break;
      }
    },
    render(run, mix, dt, real, still, calmly, extra = {}) {
      time += dt;
      shared.uTime.value = time;
      const p = place(run, mix, at), h = run.hero;
      shared.uHero.value.copy(p);
      rig.update(run, p.x, p.y, p.z, extra.hold ? 0 : real, calmly);
      hero.update(run, p.x, p.y, p.z, dt, real, mix);
      foes.update(run, mix, dt, real);
      ruins.update(run, time, dt, calmly);
      ruins.fade(rig.camera.position, p, real);
      effects.update(run, mix, p.x, p.y, p.z, dt, real, rig.camera, h.state === 'move' ? Math.hypot(h.vx, h.vz) : 0);

      // Who bends the grass: the hero and the nearest few.
      push[0].set(p.x, p.z, h.state === 'dash' ? 1.5 : 1.05, 1);
      const others = run.enemies.filter(e => e.state !== 'dead' && e.z > 3);
      for (let i = 1; i < 6; i++) { const e = others[i - 1]; if (e) push[i].set(e.x, e.z, e.radius + .75, 1); else push[i].set(0, 0, .01, 0); }
      swipe = Math.max(0, swipe - dt * 3.4);
      const side = Math.sign(sweep.w) || 1;
      sweep.z = 1.4 + (1 - swipe) * 2.2;
      sweep.w = side * Math.max(swipe * swipe * 1.5, 1e-4);
      const q = QUALITY[level], camera = rig.camera;
      grass.update(camera.position, q.grass, 2 * Math.tan(camera.fov * Math.PI / 360) / (tall * renderer.getPixelRatio()));

      // The shadow box stands ahead of you and moves in whole texels, so edges stay still.
      center.set(Math.sin(rig.yaw), 0, Math.cos(rig.yaw)).multiplyScalar(12).add(p);
      right.set(SUN.z, 0, -SUN.x).normalize();
      up.copy(SUN).cross(right).normalize();
      const texel_ = reach * 2 / q.shadow, a = center.dot(right), b = center.dot(up);
      center.addScaledVector(right, Math.round(a / texel_) * texel_ - a).addScaledVector(up, Math.round(b / texel_) * texel_ - b);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(SUN, 75);
      sun.target.updateMatrixWorld();

      renderer.info.reset();
      post.render(scene, camera);
      stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
    screen(x, y, z, out) {
      out.set(x, y, z).project(rig.camera);
      return { x: (out.x * .5 + .5) * width, y: (.5 - out.y * .5) * tall, ahead: out.z < 1 };
    }
  };
  return view;
}
