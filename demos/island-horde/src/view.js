import * as T from 'three';
import { clay, enemyModels, gold, makeHero, orb } from './view/models.js';
import { dressWorld } from './view/world.js';
import { createEffects, disk, flat, plainGold } from './view/effects.js';

const { lerp, clamp, smoothstep } = T.MathUtils;
const pitch = 50 * Math.PI / 180;
const sine = Math.sin(pitch), cosine = Math.cos(pitch);
const fov = 34, tangent = Math.tan(fov * Math.PI / 360);
const types = ['blob','boar','spitter','boss'];
const cap = 136;
const bob = (x, p) => Math.abs(Math.sin(x * p));
const clamp01 = x => clamp(x, 0, 1);

export function createView(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0xc7e4ea, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(fov, 1, .12, 220);
  scene.add(new T.HemisphereLight(0xbde9ff, 0xb9d9c4, 1.84));
  const sun = new T.DirectionalLight(0xffedc6, 2.12);
  const lightDirection = new T.Vector3(-.64, .63, -.43).normalize();
  const lightRight = new T.Vector3(0, 1, 0).cross(lightDirection).normalize();
  const lightUp = new T.Vector3().crossVectors(lightDirection, lightRight);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = .3;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.layers.enable(1);
  sun.shadow.radius = 3.1;
  sun.shadow.bias = -.00032;
  sun.shadow.normalBias = .026;
  scene.add(sun, sun.target);

  const clouds = dressWorld(scene);
  const { root: hero, skin, cape, legs } = makeHero();
  scene.add(hero);
  const hand = new T.Mesh(orb, plainGold);
  hero.add(hand);
  const contact = disk(scene, flat(0xf6f0e5, .77), .90);
  const dashMeter = new T.Mesh(new T.RingGeometry(.71, .80, 48).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    uniforms: { progress: { value: 0 }, gold: { value: new T.Color(gold) } },
    transparent: true, depthWrite: false,
    vertexShader: `varying vec2 p; void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 p; uniform float progress; uniform vec3 gold;
      void main(){float a=atan(p.x,-p.y)*.15915494; a=fract(a+1.);
        gl_FragColor=vec4(gold,a < progress ? .94 : .22);
        #include <colorspace_fragment>
      }`
  }));
  scene.add(dashMeter);
  const fx = createEffects(scene);

  const enemyClay = clay.clone();
  enemyClay.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float flash; varying float vFlash;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFlash = flash;');
    shader.fragmentShader = 'varying float vFlash;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight = mix(outgoingLight, vFlash < 0. ? vec3(.52,.19,.30) : vec3(1.), abs(vFlash));\n#include <opaque_fragment>');
  };
  const models = enemyModels();
  // Small details belong in the color pass. The shadow only needs the body silhouette.
  const shadowBodies = new T.InstancedMesh(orb, new T.MeshBasicMaterial(), cap);
  shadowBodies.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadowBodies.layers.set(1);
  shadowBodies.frustumCulled = false;
  shadowBodies.castShadow = true;
  shadowBodies.count = 0;
  scene.add(shadowBodies);
  const batches = {};
  for (const type of types) {
    const model = models[type];
    const flash = new T.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(T.DynamicDrawUsage);
    model.setAttribute('flash', flash);
    const mesh = new T.InstancedMesh(model, enemyClay, cap);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    batches[type] = mesh;
    scene.add(mesh);
  }
  const ids = new Int32Array(2048).fill(-1);
  const flashTime = .064;
  const bossFlashMs = 60, bossFlashIntervalMs = 250;
  let bossFlashAt = -Infinity;
  const hit = new Float32Array(ids.length), pushX = new Float32Array(ids.length), pushZ = new Float32Array(ids.length);
  const pops = Array.from({length: 28}, () => ({time: 0}));
  const pose = new T.Object3D();
  pose.rotation.order = 'YXZ';
  hero.rotation.order = 'YXZ';
  const aim = new T.Vector3(), v = new T.Vector3(), point = new T.Vector3();
  const ground = { left:0, right:0, up:0, down:0 };
  const frame = new Float32Array(240);
  let cursor = 0, samples = 0, popCursor = 0;
  let clock = 0, width = 1, height = 1, distance = 39, portrait = false;
  let cx = 0, cz = 0, vx = 0, vz = 0, intro = 1, trauma = 0, nod = 0, shot = 0, fall = 0, heading = 0;
  let displayX = 0, displayZ = 0;
  const ndc = { x: 0, y: 0, visible: false };
  const heroScreen = { x: 0, y: 0 };
  const shadowPoint = new T.Vector3();
  const corners = [[-1,-1],[1,-1],[-1,1],[1,1]];
  const readyEnemies = [
    { id: -10, type: 'blob', x: -3.5, z: 8.7, px: -3.5, pz: 8.7, fx: .37, fz: .93, radius: .5, age: .23, state: 'walk' },
    { id: -11, type: 'blob', x: .80, z: 6.3, px: .80, pz: 6.3, fx: -.14, fz: 1, radius: .5, age: .91, state: 'walk' },
    { id: -12, type: 'blob', x: 4.9, z: 9.1, px: 4.9, pz: 9.1, fx: -.42, fz: .91, radius: .5, age: .66, state: 'walk' }
  ];
  const readyHero = { x: 1.25, z: 13.4, px: 1.25, pz: 13.4, fx: -.27, fz: 1, dashCooldown: 0 };
  const readyRun = { hero: readyHero, enemies: readyEnemies, marks: [], trails: [], cards: {}, threat: null };
  const pixelRatio = () => Math.min(devicePixelRatio, 2);
  function resize() {
    width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    camera.aspect = width / height;
    portrait = camera.aspect < .88;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(width,height,false);
    const reach = portrait ? 9.95 : 9.35; // Extra ground absorbs follow lag and camera shake.
    const top = Math.max(.51, 1 - (portrait ? 225 : 172)/height);
    const bottom = Math.max(.55, 1 - 100/height);
    distance = Math.max(
      reach*(sine/(tangent*top)-cosine),
      reach*(sine/(tangent*bottom)+cosine),
      reach/(tangent*camera.aspect*.96)+reach*cosine
    );
  }
  resize();

  function reset(run, animate) {
    cx = run.hero.x; cz = run.hero.z;
    vx = vz = trauma = nod = shot = fall = 0;
    intro = animate ? 0 : 1;
    heading = Math.atan2(run.hero.fx,run.hero.fz);
    ids.fill(-1);
    hit.fill(-1);
    bossFlashAt = -Infinity;
    for (const p of pops) p.time = 0;
    fx.reset();
  }
  function event(e, run, reduced) {
    if (e.type !== 'death' || reduced) fx.event(e,run);
    if (e.type === 'hit') {
      const i = e.id & (ids.length-1);
      ids[i] = e.id;
      if (e.enemy === 'boss') {
        const now = performance.now();
        if (!reduced && now - bossFlashAt >= bossFlashIntervalMs) bossFlashAt = now;
      } else {
        hit[i] = flashTime;
      }
      pushX[i] = e.dx; pushZ[i] = e.dz;
    }
    if (e.type === 'death' && !reduced) {
      const p = pops[popCursor++ % pops.length];
      p.time = p.total = e.enemy === 'boss' ? .18 : .10;
      p.type = e.enemy; p.x = e.x; p.z = e.z; p.heading = Math.atan2(-e.dx,-e.dz);
      p.event = e;
    }
    if (e.type === 'fire') shot = .13;
    if (!reduced) {
      if (e.type === 'hurt') trauma = Math.min(1,trauma+.79);
      if (e.type === 'slam') trauma = Math.min(1,trauma+.56);
      if (e.type === 'won') trauma = 1;
      if (e.type === 'bossSpawn') nod = .72;
      if (e.type === 'lost') fall = .001;
    }
  }

  function castGround() {
    let left = Infinity, right = Infinity;
    for (let i = 0; i < 4; i++) {
      point.set(corners[i][0],corners[i][1], .4).unproject(camera);
      point.sub(camera.position);
      point.multiplyScalar(-camera.position.y/point.y).add(camera.position);
      if (corners[i][0] < 0) left = Math.min(left,displayX-point.x);
      else right = Math.min(right,point.x-displayX);
      if (i === 0) ground.down = point.z-displayZ;
      if (i === 2) ground.up = displayZ-point.z;
    }
    ground.left = left; ground.right = right;
  }
  function fitShadow() {
    // Project the visible patch of ground, with room for casters just outside it.
    const minX = clamp(displayX-ground.left-5,-18,18), maxX = clamp(displayX+ground.right+5,-18,18);
    const minZ = clamp(displayZ-ground.up-5,-18,18), maxZ = clamp(displayZ+ground.down+5,-18,18);
    shadowPoint.set((minX+maxX)*.5,0,(minZ+maxZ)*.5);
    const rx = (maxX-minX)*.5, rz = (maxZ-minZ)*.5;
    const sx = Math.ceil(2 + Math.abs(lightRight.x)*rx + Math.abs(lightRight.z)*rz);
    const sy = Math.ceil(3 + Math.abs(lightUp.x)*rx + Math.abs(lightUp.z)*rz);
    const texelX = 2*sx/1024, texelY = 2*sy/1024;
    const lx = shadowPoint.dot(lightRight), ly = shadowPoint.dot(lightUp);
    shadowPoint.addScaledVector(lightRight,Math.round(lx/texelX)*texelX-lx);
    shadowPoint.addScaledVector(lightUp,Math.round(ly/texelY)*texelY-ly);
    sun.target.position.copy(shadowPoint);
    sun.position.copy(shadowPoint).addScaledVector(lightDirection,48);
    const cam = sun.shadow.camera;
    if (cam.right !== sx || cam.top !== sy) {
      cam.left = -sx; cam.right = sx; cam.top = sy; cam.bottom = -sy;
      cam.updateProjectionMatrix();
    }
  }

  function cameraAt(h, dt, ready, reduced) {
    if (ready) intro = 0;
    else intro = reduced ? 1 : Math.min(1,intro + dt/.9);
    const wantsX = displayX + (h.moving ? h.fx*.35 : 0);
    const wantsZ = displayZ + (h.moving ? h.fz*.35 : 0);
    const w = 15, decay = Math.exp(-w * dt);
    const ex = cx - wantsX, ez = cz - wantsZ;
    const mx = (vx + w*ex)*dt, mz = (vz + w*ez)*dt;
    cx = wantsX + (ex+mx)*decay; cz = wantsZ + (ez+mz)*decay;
    vx = (vx-w*mx)*decay; vz = (vz-w*mz)*decay;
    cx = clamp(cx,displayX-.75,displayX+.75);
    cz = clamp(cz,displayZ-.75,displayZ+.75);
    const blend = smoothstep(intro,0,1), t = clock*39;
    const kick = reduced ? 0 : trauma*trauma;
    const angle = lerp(portrait ? .54 : .48,pitch,blend) - (reduced ? 0 : Math.sin(nod/.72*Math.PI)*.043);
    aim.set(lerp(portrait ? .55 : -8.3,cx,blend) + Math.sin(t*1.12)*.31*kick,0,
      lerp(portrait ? -3.5 : 4.5,cz - (portrait ? 1.9 : 0),blend) + Math.cos(t*1.66)*.26*kick);
    const readyDistance = portrait ? 60 + Math.max(0,720-height)*.065 : 40;
    let d = lerp(readyDistance,distance,blend);
    if (!ready) {
      const side = 8 + Math.abs(displayX - aim.x), z = displayZ - aim.z;
      const down = z + 8, up = z - 8;
      const topRoom = Math.max(.4, 1 - 2*(portrait ? 87 : 72)/height);
      const bottomRoom = Math.max(.35, 1 - 2*(portrait ? 112 : 58)/height);
      const ca = Math.cos(angle), sa = Math.sin(angle);
      // Keep the eight-unit area inside the screen even during the ready transition.
      d = Math.max(d,side/(tangent*camera.aspect*.98)+down*ca,
        -up*sa/(tangent*topRoom)+up*ca,down*sa/(tangent*bottomRoom)+down*ca);
    }
    camera.position.set(aim.x,d*Math.sin(angle),aim.z+d*Math.cos(angle));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    castGround();
    fitShadow();
  }

  function render(run, alpha, dt, realDt, state, device, reduced) {
    const ready = state === 'ready';
    if (ready) run = readyRun;
    clock += reduced ? 0 : dt;
    const hitDt = state === 'paused' ? 0 : realDt;
    const bossImpact = reduced ? 0 : Math.max(0,1-(performance.now()-bossFlashAt)/bossFlashMs);
    const h = run.hero;
    displayX = lerp(h.px,h.x,alpha); displayZ = lerp(h.pz,h.z,alpha);
    if (reduced) trauma = nod = fall = 0;
    cameraAt(h,state === 'paused' ? 0 : realDt,ready,reduced);
    clouds.position.x = Math.sin(clock*.071)*2.4;
    clouds.position.z = Math.sin(clock*.049)*1.7;
    clouds.children[0].position.x = Math.sin(clock*.031)*-1.6;
    fx.begin();

    const targetHeading = Math.atan2(h.fx,h.fz);
    heading += Math.atan2(Math.sin(targetHeading-heading),Math.cos(targetHeading-heading))*Math.min(1,realDt*20);
    const running = state === 'playing' && (run.status === 'fighting' || run.status === 'breath');
    const moving = running && h.moving;
    const step = running ? clock*16 : 0, dash = running && h.dashing > 0;
    const runHop = moving ? bob(clock,16)*.12 : ready || running ? Math.sin(clock*3)*.023 : 0;
    const heroSize = ready ? 2.25 : 1.30;
    const tumble = fall ? smoothstep(fall,0,.24) : 0;
    const pulse = running && !reduced && !dash && Number.isFinite(h.immune) && h.immune > 0 ? .5 + .5*Math.sin(h.immune*42) : 0;
    skin.emissiveIntensity = .17*pulse;
    hero.position.set(displayX,.008+runHop + Math.sin(tumble*Math.PI)*.37,displayZ);
    hero.rotation.set((moving ? .15 : 0) + tumble*1.48,heading,tumble*.60);
    hero.scale.set(heroSize,heroSize,heroSize);
    if (dash && !reduced) hero.scale.multiply(pose.scale.set(.87,.80,1.46));
    cape.rotation.set(Math.sin(step)*.07-(dash ? .94 : moving ? .46 : .06),(ready || running) ? Math.sin(clock*7)*.20 : 0,Math.sin(step)*.16);
    for (let i = 0; i < 2; i++) {
      const swing = moving ? Math.sin(step + i*Math.PI) : 0;
      legs[i].position.y = Math.max(0,swing)*.10;
      legs[i].position.z = swing*.095;
    }
    hand.position.set(.40+shot*.45,.88+Math.sin(clock*5)*.075+shot*1.6,.23);
    hand.scale.setScalar(.073+shot*.25);
    contact.position.set(displayX,.022,displayZ);
    contact.scale.set(ready ? 1.12 : .73,1,ready ? 1.12 : .73);
    dashMeter.position.set(displayX,.038,displayZ);
    dashMeter.visible = !ready && device !== 'touch' && h.dashCooldown > 0;
    if (dashMeter.visible) dashMeter.material.uniforms.progress.value = 1-h.dashCooldown/run.tuning.dashCooldown;
    fx.put('shade',displayX,.018,displayZ,.59,1,.52);

    for (const type of types) batches[type].count = 0;
    shadowBodies.count = 0;
    for (const enemy of run.enemies) {
      const { type, state: intent } = enemy;
      const batch = batches[type];
      const i = enemy.id & (ids.length-1);
      const impact = enemy.type === 'boss' ? bossImpact : ids[i] === enemy.id ? Math.max(0,hit[i]/flashTime) : 0;
      if (hit[i] > -.06) hit[i] -= hitDt;
      const birth = ready || reduced ? 1 : smoothstep(enemy.age,0,.16);
      const phase = reduced ? 0 : enemy.age + enemy.id*.43 + (ready ? clock*.6 : 0);
      const prog = clamp01((enemy.stateTime || 0) / (enemy.stateDuration || 1));
      const boar = type === 'boar', boss = type === 'boss', spitter = type === 'spitter';
      const gait = bob(phase, boar ? 12 : boss ? 5.1 : 8.2);
      let hop = gait*(boss ? .17 : boar ? .047 : .16), tilt = Math.sin(phase*14)*.068;
      let sy = .90+gait*.15, stretch = 1;
      let x = lerp(enemy.px,enemy.x,alpha), z = lerp(enemy.pz,enemy.z,alpha);
      if (intent === 'warn') {
        tilt = .33; sy = .82; hop = 0; x += Math.sin(clock*42)*.04;
        if (boar) {
          const paw = Math.sin(clock*24);
          fx.put('dust',x+enemy.fx*.52+paw*.29,.075+Math.abs(paw)*.16,z+enemy.fz*.52,.12,.09,.13);
        }
      }
      if (intent === 'charge') { tilt = .19; sy = .77; stretch = 1.24; hop *= .5; }
      if (intent === 'dizzy' || intent === 'recover') {
        tilt = Math.sin(clock*13)*.12; sy = .80; hop = 0;
        if (!boss) for (let j = 0; j < 3; j++) {
          const a = j*Math.PI*2/3+clock*6;
          fx.put('white',x+Math.cos(a)*.48,1.01+Math.sin(a)*.08,z+Math.sin(a)*.48,.066,.047,.10,0,a);
        }
      }
      if (intent === 'lob') {
        tilt = prog < .14 ? -.30 : .13;
        sy = 1+Math.sin(prog*Math.PI)*.12; stretch = 1.12-prog*.13;
        if (prog < .16) {
          const inflate = Math.sin(Math.PI*prog/.16);
          for (let side = -1; side <= 1; side += 2) {
            fx.put('cheeks',x+enemy.fx*.30+enemy.fz*side*.26,.46+hop,
              z+enemy.fz*.30-enemy.fx*side*.26,.125+inflate*.08,.124+inflate*.10,.15+inflate*.06);
          }
        }
      }
      if (intent === 'slam') { tilt = -.38*prog; sy = 1+.37*prog; hop = .72*prog*prog; }
      const base = type === 'boss' ? 1.8 : boar ? .7 : .5;
      const s = enemy.radius/base*(.34+.66*birth)*(ready ? 1.95 : 1.13);
      const squash = reduced ? 0 : impact*(boss ? .36 : 1);
      if (reduced) { sy = stretch = 1; tilt = hop = 0; }
      pose.position.set(x+pushX[i]*squash*.15,hop*birth,z+pushZ[i]*squash*.15);
      let yaw = Math.atan2(enemy.fx,enemy.fz);
      if (boss && intent === 'walk') {
        // Turn the walking face slightly toward the camera on quarter views.
        yaw -= .62 * Math.sin(yaw) * (1-Math.cos(yaw));
      }
      pose.rotation.set(tilt,yaw,spitter ? Math.sin(phase*8)*.08 : 0);
      pose.scale.set(s*(2-sy)*(1+squash*.15),s*sy*(1-squash*.24),s*stretch);
      pose.updateMatrix();
      const index = batch.count++;
      batch.setMatrixAt(index,pose.matrix);
      batch.geometry.attributes.flash.setX(index,impact*impact*(boss ? -.20 : .66));
      const bodyHeight = (boss ? 1.5 : boar ? .39 : spitter ? .59 : .43)*s*sy;
      pose.position.y += bodyHeight;
      pose.scale.set(pose.scale.x*(boss ? 1.69 : boar ? .56 : .47),bodyHeight,
        pose.scale.z*(boss ? 1.7 : boar ? .76 : .47));
      pose.updateMatrix();
      shadowBodies.setMatrixAt(shadowBodies.count++,pose.matrix);
      fx.put('shade',x,.017,z,enemy.radius*(1.11-hop*.15),1,enemy.radius*(1.03-hop*.15));
    }
    if (shadowBodies.count) shadowBodies.instanceMatrix.needsUpdate = true;
    for (const p of pops) {
      if (p.time <= 0) continue;
      const batch = batches[p.type];
      const t = 1 - p.time/p.total;
      if (p.event && (reduced || t >= .54 || p.time <= hitDt)) {
        fx.event(p.event,run);
        p.event = null;
      }
      if (!reduced && p.event && batch.count < cap) {
        const s = p.type === 'boss' ? 1.44 : 1.13;
        pose.position.set(p.x,0,p.z);
        pose.rotation.set(0,p.heading,0);
        pose.scale.set(s*(1+t*.43),s*(1-t*.91),s*(1+t*.43));
        pose.updateMatrix();
        const index = batch.count++;
        batch.setMatrixAt(index,pose.matrix);
        batch.geometry.attributes.flash.setX(index,0);
      }
      p.time -= hitDt;
    }
    for (const type of types) {
      const batch = batches[type];
      if (batch.count) {
        batch.instanceMatrix.needsUpdate = true;
        batch.geometry.attributes.flash.needsUpdate = true;
      }
    }

    fx.update(run,displayX,displayZ,clock,dt,ready,reduced);
    fx.end();
    trauma = Math.max(0,trauma-realDt*2.55);
    nod = Math.max(0,nod-realDt);
    shot = Math.max(0,shot-dt);
    if (fall) fall += dt;

    ndc.visible = false;
    const threat = run.threat;
    if (threat) {
      const source = run.enemies.find(enemy => enemy.id === threat.sourceId);
      if (source) {
        v.set(source.x,.75,source.z).project(camera);
        if (Math.abs(v.x) > .94 || v.y > .83 || v.y < -.91) {
          ndc.x = v.x;
          ndc.y = -v.y;
          ndc.visible = true;
        }
      }
    }
    v.set(displayX,.8,displayZ).project(camera);
    heroScreen.x = (v.x*.5+.5)*width;
    heroScreen.y = (.5-v.y*.5)*height;
    renderer.render(scene,camera);
  }

  return {
    reset, event, render, resize, ground, edge: ndc, heroScreen,
    measure(ms) {
      if (ms > 0) {
        frame[cursor++ % frame.length] = ms;
        samples = Math.min(frame.length,samples+1);
      }
    },
    get frame() {
      const sorted = frame.slice(0,samples).sort();
      const { calls, triangles } = renderer.info.render;
      return { p50: sorted[Math.ceil(samples*.50)-1] ?? 0, p95: sorted[Math.ceil(samples*.95)-1] ?? 0,
        count:samples,calls,triangles };
    }
  };
}
