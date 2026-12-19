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
import { createPace } from './pace.js';
import { MEMORY, batchCost, chooseTier, highest, pictureTiers, startTier } from './tiers.js';

const COMMON = ['hero', 'kit'];

function textures(material, add) {
  for (const value of Object.values(material)) if (value?.isTexture) add(value);
  for (const uniforms of [material.uniforms, material.userData.uniforms]) {
    if (uniforms) for (const { value } of Object.values(uniforms)) if (value?.isTexture) add(value);
  }
}

// Bytes of one texel: channels by format times bytes by type.
const CHANNELS = { [THREE.RedFormat]: 1, [THREE.RedIntegerFormat]: 1, [THREE.RGFormat]: 2, [THREE.RGIntegerFormat]: 2, [THREE.RGBFormat]: 3 };
const SIZE = { [THREE.UnsignedByteType]: 1, [THREE.ByteType]: 1, [THREE.HalfFloatType]: 2, [THREE.UnsignedShortType]: 2, [THREE.ShortType]: 2 };
const texelBytes = t => t.type === THREE.UnsignedInt101111Type ? 4 : (CHANNELS[t.format] ?? 4) * (SIZE[t.type] ?? 4);

function materials(o, visit) {
  if (Array.isArray(o.material)) for (const m of o.material) visit(m);
  else if (o.material) visit(o.material);
  if (o.customDepthMaterial) visit(o.customDepthMaterial);
  if (o.customDistanceMaterial) visit(o.customDistanceMaterial);
}

function dispose(roots, uploaded) {
  const resources = new Set();
  function material(m) {
    if (resources.has(m)) return;
    resources.add(m);
    textures(m, t => { if (!t.isRenderTargetTexture && t !== defaultWorld) resources.add(t); });
  }
  for (const root of roots) root.traverse(o => {
    if (o.geometry) resources.add(o.geometry);
    if (o.skeleton) resources.add(o.skeleton);
    if (o.isInstancedMesh) resources.add(o);
    materials(o, material);
  });
  if (uploaded) for (const t of uploaded) if (!t.isRenderTargetTexture && t !== defaultWorld) resources.add(t);
  for (const resource of resources) {
    resource.dispose();
    resource.image?.close?.();                            // a decoded picture outlives its texture
  }
}

const lerp = (a, b, t) => a + (b - a) * t;
// A message, not a timer: timers of a page in the background run once a second.
const channel = new MessageChannel(), waiting = [];
channel.port1.onmessage = () => waiting.shift()();
const yieldTask = () => new Promise(resolve => { waiting.push(resolve); channel.port2.postMessage(0); });
const visible = () => document.hidden ? new Promise(resolve => {
  const look = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', look); resolve(); } };
  document.addEventListener('visibilitychange', look);
}) : undefined;
function makeBreathe(onWait) {
  let started = performance.now();
  return async () => {
    if (performance.now() - started < 12) return;
    onWait?.();
    await yieldTask();
    started = performance.now();
  };
}

export async function createView(canvas, rig, { quality = null, picture = 'auto', pace = createPace({ sharp: quality !== null }) } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', depth: false, stencil: false });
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
  const gl = renderer.getContext(), eye = new THREE.PerspectiveCamera(48, 1, .1, 1400), aim = new THREE.Vector3();
  let stage, hero, foes, roots, uploaded, show = false, reach = 30, onCue, pending = Promise.resolve();
  let width, tall, phone, tier, costs = [], selecting = false, lastRun, lastMix, lastCalm;
  let memory = { shadows: 0, textures: 0, buffers: 0 };
  const readSize = () => {
    width = canvas.clientWidth || innerWidth;
    tall = canvas.clientHeight || innerHeight;
  };
  const rows = () => pictureTiers(width, tall, devicePixelRatio, phone);

  function setTier(row) {
    tier = row;
    post.resize(row.w, row.h, row);
    sun.shadow.mapSize.set(row.shadow, row.shadow);
  }

  // Targets, shadow maps and textures together stay in the budget (the contract's count: the canvas has its own cap).
  const fits = row => post.bytesFor(row.w, row.h, row) + row.shadow ** 2 * 8 + memory.textures <= (phone ? MEMORY.phone : MEMORY.other);

  function resize() {
    readSize();
    rig.resize(width, tall);
    if (!show || selecting) return;
    const list = rows();
    setTier(list[quality ?? highest(list, fits, tier.index)]);      // a bigger window may not fit the tier it had
    if (canvas.width !== tier.w || canvas.height !== tier.h) renderer.setSize(tier.w, tier.h, false);
  }

  async function waitForCard() {
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) throw new Error('The graphics context was lost during loading');
    gl.flush();
    try {
      let status;
      while ((status = gl.clientWaitSync(fence, 0, 0)) === gl.TIMEOUT_EXPIRED) await yieldTask();
      if (status === gl.WAIT_FAILED) throw new Error('Could not wait for the graphics card');
    } finally {
      gl.deleteSync(fence);
    }
  }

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
      last = Math.max(last, ratio * .5);
      progress(last);
    };
    if (progress) {
      for (const f of files) f.progress.add(report);
      report();
    }
    try {
      const bytes = await Promise.all(files.map(f => f.ready));
      progress?.(.5);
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
    defaultWorld.dispose();
    dispose([...roots, effects.group], uploaded);
    effects.group.traverse(o => { if (o.customDepthMaterial) delete o.customDepthMaterial; });
    stage.dispose();
    post.drop();
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    renderer.renderLists.dispose();
    if (show) rig.place(null);
    stage = hero = foes = roots = uploaded = null;
    lastRun = null;
    costs = [];
    memory = { shadows: 0, textures: 0, buffers: 0 };
    show = false;
  }

  function clearBodies() { foes.reset(); effects.reset(); hero.reset(); }

  async function load(name, progress) {
    let last = 0;
    const report = value => { last = Math.max(last, value); progress(last); };
    report(0);
    const bytes = await fetchStage(name, report);
    if (stage) drop(stage.name);
    readSize();
    phone = matchMedia('(pointer: coarse)').matches && Math.min(width, tall) < 700;

    let steps = 0;
    const breathe = makeBreathe(() => { if (last < .8) report(.79 - .22 / (1 + ++steps * .08)); });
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
      const kit = { renderer, shared, toon, stone, effects, rig, parts, phone, cue: e => { if (show && !selecting) onCue?.(e); } };
      const spec = STAGES[name], stageFiles = Object.fromEntries(spec.files.map(file => [file, files[file]]));
      report(.69);
      nextStage = await spec.build(kit, stageFiles, breathe);
      nextHero = await makeHero(files.hero, parts.h_blade, nextStage.ground, breathe);
      nextFoes = await makeFoes({ kinds: spec.foes, parts, files: stageFiles, clips: files.hero.animations, ground: nextStage.ground }, breathe);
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
    for (const root of [stage.group, hero.group, hero.world, foes.group, effects.group]) root.traverse(o => {
      if (o.isMesh && o.castShadow) o.customDepthMaterial ??= depth;
    });
    roots = [stage.group, hero.group, hero.world, foes.group, ...Object.values(files).map(f => f.scene)];
    reach = stage.reach ?? 30;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    sun.shadow.camera.updateProjectionMatrix();
    scene.add(stage.group, hero.group, hero.world, foes.group);
    effects.place(stage);
    mood.set(stage.mood, 0);
    report(.8);
    try {
      await yieldTask();
      await preparePicture(breathe, report, true);
      clearBodies();
    } catch (error) {
      drop(name);
      depth.dispose();
      throw error;
    }
    report(1);
  }

  const at = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), center = new THREE.Vector3();
  let time = 0;
  const stats = { calls: 0, triangles: 0 }, frame = { hero: at };
  let pixels = 0;

  function place({ hero: h }, mix) { at.set(lerp(h.px, h.x, mix), lerp(h.py, h.y, mix), lerp(h.pz, h.z, mix)); }

  function shadow(yaw) {
    // Move the shadow box in whole texels so its edges stay still.
    center.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(12).add(at);
    const direction = shared.uSun.value;
    right.set(direction.z, 0, -direction.x).normalize();
    if (!right.lengthSq()) right.x = 1;
    up.copy(direction).cross(right).normalize();
    const texel = reach * 2 / tier.shadow, a = center.dot(right), b = center.dot(up);
    center.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(direction, 75);
    sun.target.updateMatrixWorld();
  }

  function updatePicture(run, camera, mix, dt, real, calm, scale, detail = 1) {
    hero.update(run, at.x, at.y, at.z, dt, real, mix);
    foes.update(run, mix, dt, real);
    const side = Math.sqrt(scale);
    frame.width = Math.max(1, Math.floor(tier.w * side));
    frame.tall = Math.max(1, Math.floor(tier.h * side));
    frame.camera = camera; frame.time = time; frame.dt = dt; frame.real = real;
    frame.mix = mix; frame.calm = calm; frame.tier = tier; frame.detail = detail;
    effects.update(run, frame);
    stage.update(run, frame);
    stage.fade?.(camera.position, at, real);
    effects.finish(dt);
  }

  function shot({ run, at: from, to, lens }) {
    clearBodies();                                        // every run counts its foes from one
    eye.layers.set(0);
    eye.aspect = tier.w / tier.h;
    eye.fov = lens ?? 48;
    eye.position.fromArray(from);
    eye.lookAt(aim.fromArray(to));
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    at.set(run.hero.x, run.hero.y, run.hero.z);
    updatePicture(run, eye, 1, 0, 0, true, 1);
    shadow(Math.atan2(aim.x - eye.position.x, aim.z - eye.position.z));
  }

  function sceneTextures() {
    const found = new Set(uploaded), checked = new Set();
    found.add(shared.uWorld.value);
    const visit = m => {
      if (checked.has(m)) return;
      checked.add(m);
      textures(m, t => found.add(t));
    };
    scene.traverse(o => {
      materials(o, visit);
      if (o.skeleton?.boneTexture) found.add(o.skeleton.boneTexture);
    });
    return found;
  }

  function accountMemory() {
    let total = 0, shadows = 0, buffers = 0;
    for (const t of sceneTextures()) {
      if (!t.image?.width) continue;
      total += t.image.width * t.image.height * texelBytes(t) * (t.generateMipmaps ? 4 / 3 : 1);
    }
    const attributes = new Set();
    const count = a => { if (a) attributes.add(a.isInterleavedBufferAttribute ? a.data : a); };
    scene.traverse(o => {
      if (o.shadow?.map) shadows += o.shadow.map.width * o.shadow.map.height * 8;
      if (o.geometry) {
        count(o.geometry.index);
        for (const a of Object.values(o.geometry.attributes)) count(a);
      }
      if (o.isInstancedMesh) { count(o.instanceMatrix); count(o.instanceColor); }
    });
    for (const a of attributes) buffers += a.array.byteLength;
    memory = { textures: Math.round(total), shadows, buffers };
  }

  async function warmDraws(output, breathe, report) {
    const meshes = [], lights = [], hidden = [];
    scene.traverse(o => {
      if (!o.visible) hidden.push(o);
      if (o.isLight) lights.push(o);
      if (o.geometry) meshes.push(o);
      if (o.skeleton && !o.skeleton.boneTexture) o.skeleton.computeBoneTexture();
    });
    // Compile materials against the same lights and output format as the scene pass.
    const batch = new THREE.Group(), compiling = [];
    renderer.setRenderTarget(post.scene);
    try {
      for (let i = 0; i < meshes.length; i += 12) {
        batch.children = meshes.slice(i, i + 12);
        compiling.push(renderer.compileAsync(batch, eye, scene));
        await breathe();
      }
      await Promise.all(compiling);
    } finally {
      renderer.setRenderTarget(null);
    }
    await post.compileOutput();
    report(.86);
    // Shadow rendering can replace a depth material's maps after this upload.
    uploaded = sceneTextures();
    for (const texture of uploaded) {
      if (!texture.isRenderTargetTexture) renderer.initTexture(texture);
      await breathe();
    }
    report(.90);
    // The spare eye sees only one batch at a time, including its shadow casters.
    const warmLayer = 31;
    for (const o of lights) o.layers.enable(warmLayer);
    for (const o of hidden) o.visible = true;
    eye.layers.set(warmLayer);
    try {
      for (let i = 0; i < meshes.length; i += 16) {
        const counts = new Map();
        const batch = meshes.slice(i, i + 16).map(o => {
          const g = o.geometry, saved = [o, o.layers.mask, o.frustumCulled, o.count];
          if (!counts.has(g)) counts.set(g, [g.instanceCount, g.drawRange.count]);
          o.layers.enable(warmLayer);
          o.frustumCulled = false;
          if (g.isInstancedBufferGeometry) g.instanceCount = 1;
          if (o.isInstancedMesh) o.count = 1;
          if (g.drawRange.count === 0) g.drawRange.count = 3;
          return saved;
        });
        try {
          renderer.setRenderTarget(post.scene);
          renderer.render(scene, eye);
        } finally {
          renderer.setRenderTarget(null);
          for (const [o, mask, culled, count] of batch) {
            o.layers.mask = mask;
            o.frustumCulled = culled;
            if (o.isInstancedMesh) o.count = count;
          }
          for (const [g, [instances, draw]] of counts) {
            if (g.isInstancedBufferGeometry) g.instanceCount = instances;
            g.drawRange.count = draw;
          }
        }
        report(.90 + .06 * Math.min(1, (i + 16) / meshes.length));
        await breathe();
      }
    } finally {
      eye.layers.set(0);
      for (const o of lights) o.layers.disable(warmLayer);
      for (const o of hidden) o.visible = false;
    }
    post.render(scene, eye, tier.w, tier.h, output);
    await waitForCard();
  }

  async function preparePicture(breathe, report, warm, again = true) {
    accountMemory();
    const list = rows(), old = tier;
    let top = highest(list, fits);
    const first = list[startTier(list, fits, quality)];
    const measured = [], output = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const setup = row => { setTier(row); output.setSize(row.w, row.h); };
    selecting = true;
    try {
      setup(first);
      shot(stage.views[0]);
      if (warm) await warmDraws(output, breathe, report);
      accountMemory();                                      // the warm-up made bone textures
      top = highest(list, fits);
      // Never more than a 60 Hz slot: the rate may be disturbed by loading, and steady 30 is not a goal.
      let chosen = quality !== null ? first : await chooseTier(list, picture, Math.min(1000 / 60, 1000 * pace.every / pace.rate), async row => {
        setup(row);
        let worst = 0;
        for (let i = 0; i < stage.views.length; i++) {
          shot(stage.views[i]);
          post.render(scene, eye, tier.w, tier.h, output);
          await waitForCard();
          const ms = await batchCost(async () => {
            await visible();
            await breathe();
            const start = performance.now();
            for (let j = 0; j < 4; j++) {
              post.render(scene, eye, tier.w, tier.h, output);
              if (j < 3 && performance.now() - start > 24) await breathe();
            }
            await waitForCard();
            return document.hidden ? Infinity : (performance.now() - start) / 4;
          });
          worst = Math.max(worst, ms);
          measured.push({ tier: row.index, view: i, ms });
        }
        report(.99);
        return worst;
      }, top);
      readSize();
      const now = rows();
      if (now[chosen.index].w !== chosen.w || now[chosen.index].h !== chosen.h) {
        if (again) return await preparePicture(breathe, report, false, false);      // turned or resized meanwhile
        chosen = now[quality ?? highest(now, fits, chosen.index)];     // turned again: what fits now
      }
      setup(chosen);
      shot(stage.views[0]);
      post.render(scene, eye, tier.w, tier.h, output);
      await waitForCard();
      costs = measured;
      accountMemory();
    } catch (error) {
      if (show) setTier(old);
      throw error;
    } finally {
      output.dispose();
      selecting = false;
    }
  }

  function present(run, mix, dt, real, calm) {
    const camera = rig.camera, scale = pace.scale;
    updatePicture(run, camera, mix, dt, real, calm, scale, pace.detail);
    shadow(rig.yaw);
    renderer.info.reset();
    post.render(scene, camera, frame.width, frame.tall);
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    pixels = Math.sqrt(frame.width * frame.tall / (width * tall));
  }

  const view = {
    renderer, scene, resize,
    get stage() { return stage; },
    fetch(name) { return fetchStage(name).then(() => undefined); },
    load(name, progress = () => {}) {
      const next = pending.then(() => load(name, progress));
      pending = next.catch(() => {});
      return next;
    },
    drop(name) {
      const next = pending.then(() => drop(name));
      pending = next.catch(() => {});
      return next;
    },
    show(name, run) {
      if (stage?.name !== name) throw new Error(`Stage ${name} is not loaded`);
      view.setMood(stage.mood);
      rig.place(stage.camera, stage.ground);
      effects.place(stage);
      show = true;
      resize();
      pace.place();
      view.reset(run, true);
    },
    setPicture(mode) {
      const next = pending.then(async () => {
        picture = mode;
        if (!stage || quality !== null) return tier?.index;
        try {
          await preparePicture(makeBreathe(), () => {}, false);
        } finally {
          if (show) {
            resize();
            pace.place();
            if (lastRun) {
              // The measured pictures moved doors, cloth and lights: let them settle back before the one picture of a pause.
              clearBodies();
              stage.reset?.(lastRun, false);
              place(lastRun, lastMix);
              for (let i = 0; i < 40; i++) updatePicture(lastRun, rig.camera, lastMix, 1 / 60, 1 / 60, true, pace.scale, pace.detail);
              present(lastRun, lastMix, 0, 0, lastCalm);
            }
          }
        }
        return tier.index;
      });
      pending = next.catch(() => {});
      return next;
    },
    /** Lab only: the ways the card test draws this place. */
    ways: ['empty', 'full', 'part', 'small', 'no-msaa', 'no-glow', 'no-shadow', 'tier0', 'full-again'],
    /** Lab only: switches to one way of drawing the still place; draw() puts one picture on the screen, cost() is
     *  what one picture costs the card in ms, done() puts everything back. */
    way(name) {
      const base = tier, camera = rig.camera, side = Math.sqrt(.55), auto = renderer.shadowMap.autoUpdate;
      const change = { part: { scale: .55 }, small: { tier: { ...base, w: Math.floor(base.w * side), h: Math.floor(base.h * side) } },
        'no-msaa': { tier: { ...base, samples: 0 } }, 'no-glow': { tier: { ...base, glow: false } },
        'no-shadow': { shadow: false }, tier0: { tier: rows()[0] } }[name] ?? {};
      setTier(change.tier ?? base);
      if (canvas.width !== tier.w || canvas.height !== tier.h) renderer.setSize(tier.w, tier.h, false);   // a real smaller picture
      renderer.shadowMap.autoUpdate = change.shadow !== false;
      const k = Math.sqrt(change.scale ?? 1), pw = Math.floor(tier.w * k), ph = Math.floor(tier.h * k);
      const draw = () => {
        if (name !== 'empty') return post.render(scene, camera, pw, ph);
        renderer.setRenderTarget(null);
        renderer.clear();
      };
      return {
        draw,
        async cost(breathe) {
          draw();
          await waitForCard();
          return batchCost(async () => {
            await breathe();
            const start = performance.now();
            for (let j = 0; j < 10; j++) draw();
            await waitForCard();
            return document.hidden ? Infinity : (performance.now() - start) / 10;
          });
        },
        done() {
          setTier(base);
          if (canvas.width !== base.w || canvas.height !== base.h) renderer.setSize(base.w, base.h, false);
          renderer.shadowMap.autoUpdate = auto;
        },
        size: { w: base.w, h: base.h, tier: base.index }
      };
    },
    setMood(value, seconds = 0) { mood.set(value, seconds); },
    cue(callback) { onCue = callback; },
    onLost(callback) {
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); callback(e); });
    },
    get frame() {
      const { shadows, textures, buffers } = memory;
      return { level: tier?.index, scale: pace.scale, detail: pace.detail, every: pace.every, slow: pace.slow,
        ...pace.stats, ...stats, pixels, costs,
        bytes: { targets: post.bytes() + shadows, textures, buffers: buffers + canvas.width * canvas.height * 8 } };
    },
    reset(run, fresh) {
      clearBodies();
      stage.reset?.(run, fresh);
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
    /** The eye follows on every step of the clock, drawn or not: where you walk depends on where you look. */
    follow(run, mix, real, calm) {
      if (!show) return;
      place(run, mix);
      stage.shot?.(run, rig, at, real, calm);              // a stage's own short shots, from the run's beats
      rig.update(run, at.x, at.y, at.z, real, calm);
    },
    render(run, mix, dt, real, calm) {
      if (!show || selecting) return;
      time += dt;
      shared.uTime.value = time;
      mood.update(real);
      place(run, mix);
      const { uHurt, uFadeOut } = post.grade, down = run.status === 'down';
      uHurt.value += ((run.hero.immune > 40 ? 1 : down ? .8 : 0) - uHurt.value) * Math.min(1, real * 9);
      uFadeOut.value += ((down && run.downTick > 55 ? 1 : 0) - uFadeOut.value) * Math.min(1, real * 7);
      present(run, mix, dt, real, calm);
      lastRun = run; lastMix = mix; lastCalm = calm;
    },
    screen(x, y, z, out) {
      out.set(x, y, z).project(rig.camera);
      return { x: (out.x * .5 + .5) * width, y: (.5 - out.y * .5) * tall, ahead: out.z < 1 };
    }
  };
  return view;
}
