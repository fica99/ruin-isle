// Puts the picture together: reads the state of the sim, never changes it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { defaultWorld, shared, stone, toon } from './light.js';
import { makeMood } from './mood.js';
import { STAGES } from './stages/index.js';
import { makeHero } from './hero.js';
import { makeFoes } from './foes.js';
import { makeEffects } from './effects.js';
import { makePost } from './post.js';

const COMMON = ['hero', 'kit'];

function dispose(roots) {
  const resources = new Set();
  function material(m) {
    if (!m || resources.has(m)) return;
    resources.add(m);
    for (const value of Object.values(m)) if (value?.isTexture) resources.add(value);
    for (const { value } of Object.values(m.userData.uniforms ?? {})) {
      if (value?.isTexture && !value.isRenderTargetTexture) resources.add(value);
    }
  }
  for (const root of roots) root.traverse(o => {
    if (o.geometry) resources.add(o.geometry);
    if (o.skeleton) resources.add(o.skeleton);
    if (o.isInstancedMesh) resources.add(o);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) material(m);
    material(o.customDepthMaterial);
    material(o.customDistanceMaterial);
  });
  for (const resource of resources) resource.dispose();
}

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
  const loader = new GLTFLoader(), cache = new Map(), mood = makeMood();
  const scene = new THREE.Scene(), post = makePost(renderer), effects = makeEffects();
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.bias = -.0006;
  sun.shadow.normalBias = .035;
  sun.shadow.radius = 1.6;
  Object.assign(sun.shadow.camera, { near: 1, far: 150 });
  scene.add(sun, sun.target, effects.group);
  let stage, hero, foes, roots, show = false, reach = 30, onCue, pending = Promise.resolve();

  function asset(name) {
    if (cache.has(name)) return cache.get(name);
    const file = { total: 0, bytes: 0, done: false, progress: new Set() };
    cache.set(name, file);
    file.ready = (async () => {
      const response = await fetch(`./${name}.glb`);
      if (!response.ok) throw new Error(`Could not fetch ${name}.glb: ${response.status}`);
      file.total = Number(response.headers.get('Content-Length'));
      const reader = response.body.getReader(), chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        file.bytes += value.length;
        for (const report of file.progress) report();
      }
      const bytes = new Uint8Array(file.bytes);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      file.done = true;
      for (const report of file.progress) report();
      return bytes.buffer;
    })().catch(error => { cache.delete(name); throw error; });
    return file;
  }

  async function fetchStage(name, progress) {
    const names = [...COMMON, ...STAGES[name].files], files = names.map(asset);
    let last = 0;
    const report = () => {
      const totals = files.every(f => f.total > 0);
      const ratio = totals ? files.reduce((sum, f) => sum + Math.min(f.bytes, f.total), 0) / files.reduce((sum, f) => sum + f.total, 0)
        : files.filter(f => f.done).length / files.length;
      last = Math.max(last, ratio * .6);
      progress(last);
    };
    if (progress) {
      for (const f of files) f.progress.add(report);
      report();
    }
    try {
      const bytes = await Promise.all(files.map(f => f.ready));
      progress?.(.6);
      return Object.fromEntries(names.map((name, i) => [name, bytes[i]]));
    } finally {
      for (const f of files) f.progress.delete(report);
    }
  }

  function drop(name) {
    if (!stage || stage.name !== name) return;
    scene.remove(stage.group, foes.group, hero.group, hero.world);
    effects.place(null);
    effects.reset();
    shared.uWorld.value = defaultWorld;
    shared.uArea.value.set(0, 0, 1, 1);
    shared.uFire.value.set(0, 0, 0, 0);
    shared.uStorm.value = 0;
    shared.uGlow.value = 0;
    dispose(roots);
    stage.dispose();
    renderer.renderLists.dispose();
    rig.place(null);
    stage = hero = foes = roots = null;
    show = false;
  }

  async function load(name, progress) {
    let last = 0;
    const report = value => { last = Math.max(last, value); progress(last); };
    report(0);
    const bytes = await fetchStage(name, report);
    if (stage) drop(stage.name);

    let started = performance.now(), steps = 0;
    const breathe = () => {
      if (performance.now() - started < 12) return;
      report(.97 - .28 / (1 + ++steps * .08));
      return new Promise(resolve => setTimeout(() => { started = performance.now(); resolve(); }, 0));
    };
    const files = {};
    // A stage owns its depth variants so the renderer can release them with the other programs.
    const depth = new THREE.MeshDepthMaterial();
    let nextStage, nextHero, nextFoes;
    try {
      for (const [file, data] of Object.entries(bytes)) {
        files[file] = await loader.parseAsync(data, './');
        await breathe();
      }
      const parts = {};
      files.kit.scene.traverse(o => { if (o.isMesh) parts[o.name] = o; });
      const kit = { renderer, shared, toon, stone, effects, rig, parts, cue: e => onCue?.(e) };
      const spec = STAGES[name], stageFiles = Object.fromEntries(spec.files.map(file => [file, files[file]]));
      report(.69);
      nextStage = await spec.build(kit, stageFiles, breathe);
      nextHero = await makeHero(files.hero, parts.h_blade, nextStage.ground, breathe);
      nextFoes = await makeFoes({ kinds: spec.foes, parts, files: stageFiles, clips: files.hero.animations, ground: nextStage.ground, depth }, breathe);
    } catch (error) {
      const built = [nextStage?.group, nextHero?.group, nextHero?.world, ...Object.values(files).map(f => f.scene)];
      dispose(built.filter(Boolean));
      nextStage?.dispose();
      depth.dispose();
      shared.uWorld.value = defaultWorld;
      shared.uArea.value.set(0, 0, 1, 1);
      throw error;
    }
    stage = nextStage;
    hero = nextHero;
    foes = nextFoes;
    for (const root of [stage.group, hero.group, hero.world]) root.traverse(o => {
      if (o.isMesh && o.castShadow) o.customDepthMaterial ??= depth;
    });
    roots = [stage.group, hero.group, hero.world, foes.group, ...Object.values(files).map(f => f.scene)];
    reach = stage.reach ?? 30;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    sun.shadow.camera.updateProjectionMatrix();
    report(1);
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

  function drawHidden() {
    const before = [];
    scene.traverse(o => { before.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    const empty = new Set(before.map(([o]) => o.geometry).filter(g => g?.instanceCount === 0));
    for (const g of empty) g.instanceCount = 1;
    post.render(scene, rig.camera);
    for (const g of empty) g.instanceCount = 0;
    for (const [o, visible, culled] of before) { o.visible = visible; o.frustumCulled = culled; }
  }

  // Upload the shared effects and post passes before the first stage owns any GPU resources.
  sun.position.copy(shared.uSun.value);
  drawHidden();
  await renderer.compileAsync(effects.group, rig.camera, scene);

  /** Draws everything once, also what is hidden or behind you, so shaders and buffers are ready before the first step. */
  async function warm(run) {
    view.reset(run, false);
    view.render(run, 1, 0, 0);
    await renderer.compileAsync(scene, rig.camera);
    drawHidden();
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
  let time = 0;
  const stats = { calls: 0, triangles: 0 }, frame = { camera: rig.camera, hero: at };
  const view = {
    renderer, rig, scene, effects, post, resize, measure, warm, drop,
    get hero() { return hero; },
    get foes() { return foes; },
    get stage() { return stage; },
    fetch(name) { return fetchStage(name).then(() => undefined); },
    load(name, progress = () => {}) {
      const next = pending.then(() => load(name, progress));
      pending = next.catch(() => {});
      return next;
    },
    show(name, run) {
      if (stage?.name !== name) throw new Error(`Stage ${name} is not loaded`);
      view.setMood(stage.mood);
      rig.place(stage.camera);
      effects.place(stage);
      if (!show) scene.add(stage.group, hero.group, hero.world, foes.group);
      show = true;
      view.reset(run, true);
    },
    setMood(value, seconds = 0) { mood.set(value, seconds); },
    cue(callback) { onCue = callback; },
    onLost(callback) {
      const lost = e => { e.preventDefault(); callback(e); };
      canvas.addEventListener('webglcontextlost', lost);
      return () => canvas.removeEventListener('webglcontextlost', lost);
    },
    get stats() { return stats; },
    get frame() {
      const sorted = [...recent].sort((a, b) => a - b), pick = p => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
      return { level, p50: pick(.5), p95: pick(.95), p99: pick(.99), calls: stats.calls, triangles: stats.triangles, pixels: renderer.getPixelRatio() };
    },
    reset(run, fresh) {
      foes.reset();
      effects.reset();
      hero.reset();
      stage.reset?.(fresh);
      if (fresh) { settle = 3000; frames = []; sum = 0; }
      rig.reset(run.hero);
    },
    event(e, run, calmly) {
      effects.event(e, run);
      stage.event(e, run, calmly);
      const near = e.x === undefined ? 1 : Math.max(0, 1 - Math.hypot(e.x - run.hero.x, e.z - run.hero.z) / 16);
      switch (e.type) {
        case 'hit': rig.shake(e.index === 2 ? .42 : .20); rig.kick(e.index === 2 ? .9 : .35); break;
        case 'hurt': hero.hurt(); rig.shake(.6); break;
        case 'strike': if (e.enemyType === 'warden') rig.shake(e.move === 'stones' ? .4 : .75 * near); break;
        case 'stone': rig.shake(.4 * near); break;
        case 'crash': rig.shake(.5 * near); break;
      }
    },
    render(run, mix, dt, real, still, calmly, extra = {}) {
      time += dt;
      shared.uTime.value = time;
      mood.update(real);
      const h = run.hero, x = lerp(h.px, h.x, mix), z = lerp(h.pz, h.z, mix);
      const p = at.set(x, lerp(h.py, h.y, mix), z);
      shared.uHero.value.copy(p);
      rig.update(run, p.x, p.y, p.z, extra.hold ? 0 : real, calmly);
      hero.update(run, p.x, p.y, p.z, dt, real, mix);
      foes.update(run, mix, dt, real);
      const q = QUALITY[level], camera = rig.camera;
      frame.time = time; frame.dt = dt; frame.real = real; frame.mix = mix; frame.calm = calmly;
      const ratio = renderer.getPixelRatio();
      frame.width = width * ratio; frame.tall = tall * ratio; frame.density = q.grass;
      effects.update(run, frame);
      stage.update(run, frame);
      stage.fade?.(camera.position, p, real);
      effects.finish(dt);

      // The shadow box stands ahead of you and moves in whole texels, so edges stay still.
      center.set(Math.sin(rig.yaw), 0, Math.cos(rig.yaw)).multiplyScalar(12).add(p);
      const direction = shared.uSun.value;
      right.set(direction.z, 0, -direction.x).normalize();
      if (!right.lengthSq()) right.x = 1;
      up.copy(direction).cross(right).normalize();
      const texel_ = reach * 2 / q.shadow, a = center.dot(right), b = center.dot(up);
      center.addScaledVector(right, Math.round(a / texel_) * texel_ - a).addScaledVector(up, Math.round(b / texel_) * texel_ - b);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(direction, 75);
      sun.target.updateMatrixWorld();

      renderer.info.reset();
      post.render(scene, camera);
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
    },
    screen(x, y, z, out) {
      out.set(x, y, z).project(rig.camera);
      return { x: (out.x * .5 + .5) * width, y: (.5 - out.y * .5) * tall, ahead: out.z < 1 };
    }
  };
  return view;
}
