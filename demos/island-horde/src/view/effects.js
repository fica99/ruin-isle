import * as T from 'three';
import { colors, coral, gold, makeStar, orb, part, randomSource, roundProfile } from './models.js';

export const plainGold = new T.MeshBasicMaterial({ color: gold, fog: false });
const plainCoral = new T.MeshBasicMaterial({ color: coral, fog: false });
export const flat = (color, opacity = 1) => new T.MeshBasicMaterial({
  color, opacity, transparent: opacity < 1, depthWrite: opacity === 1, fog: false
});
const ground = new T.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
const object = new T.Object3D();
const color = new T.Color();
const { lerp } = T.MathUtils;
const strike = new T.CylinderGeometry(.54,1,1,7);
const tear = roundProfile([[0,0],[.47,.07],[.83,.25],[.89,.47],[.67,.71],[.34,.98],[.17,1.20],[0,1.52]], 16);
const flame = part(tear, 0xffca57, 0,0,0,1,1,.82);
const firePosition = flame.attributes.position, fireColor = flame.attributes.color;
const fireGold = new T.Color(0xffdb67), fireCream = new T.Color(0xfff2a3), fireTip = new T.Color(0xee8124);
for (let i = 0; i < firePosition.count; i++) {
  const y = firePosition.getY(i);
  const curl = (y/1.52)**2;
  firePosition.setX(i,firePosition.getX(i)+curl*.26);
  firePosition.setZ(i,firePosition.getZ(i)-curl*.49);
  color.copy(fireGold).lerp(fireCream,1-T.MathUtils.smoothstep(y,.20,.75));
  color.lerp(fireTip,T.MathUtils.smoothstep(y,.62,1.49));
  fireColor.setXYZ(i,color.r,color.g,color.b);
}
tear.dispose();
const stripMaterial = new T.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { tint: {value: new T.Color(0xe3b75a)} },
  vertexShader: `
    varying vec2 p;
    varying float span, radius, strength;
    void main() {
      radius = .5*length(instanceMatrix[0].xyz);
      span = length(instanceMatrix[2].xyz)-2.*radius;
      strength = instanceColor.r;
      p = position.xz*vec2(2.*radius,span+2.*radius);
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec2 p;
    varying float span, radius, strength;
    uniform vec3 tint;
    void main() {
      float d = length(vec2(p.x, p.y-clamp(p.y,-span*.5,span*.5)));
      gl_FragColor = vec4(tint,.34*strength*(1.-smoothstep(.62*radius,radius,d)));
      #include <colorspace_fragment>
    }`
});
const pools = {
  puff: [310, orb, new T.MeshLambertMaterial()],
  comet: [96, orb, flat(0xffeda0)],
  tail: [84, strike, plainGold],
  fire: [90, flame, new T.MeshBasicMaterial({ vertexColors: true })],
  scorch: [6, new T.PlaneGeometry(1,1).rotateX(-Math.PI / 2), stripMaterial],
  dust: [72, orb, flat(0xc1aacd)],
  white: [48, orb, flat(0xfdf3ee)],
  pupils: [16, orb, flat(0x574768)],
  cheeks: [2, orb, new T.MeshLambertMaterial({ color: 0x68c3bc })],
  star: [52, makeStar(), plainGold],
  streak: [42, orb, flat(gold, .48)],
  bolt: [56, strike, plainGold],
  shade: [146, ground, flat(0x395960, .19)]
};
export function disk(scene, material, hole = 0) {
  const shape = hole ? new T.RingGeometry(hole, 1, 64).rotateX(-Math.PI / 2) : ground;
  const mesh = new T.Mesh(shape, material);
  scene.add(mesh);
  return mesh;
}

export function createEffects(scene) {
  const meshes = {};
  for (const [kind, [cap, shape, material]] of Object.entries(pools)) {
    const mesh = new T.InstancedMesh(shape, material, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (kind === 'puff' || kind === 'scorch') {
      mesh.setColorAt(0, color);
      mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    }
    meshes[kind] = mesh;
    scene.add(mesh);
  }
  const kinds = Object.keys(meshes);
  const sparks = Array.from({length: 36}, () => ({ life: 0 }));
  const dust = Array.from({length: 208}, () => ({ life: 0 }));
  const bolts = Array.from({length: 8}, () => ({ life: 0 }));
  const ripples = Array.from({length: 7}, () => {
    const mesh = disk(scene, flat(gold, .55), .86);
    mesh.visible = false;
    const flash = disk(scene, flat(gold, .40));
    flash.visible = false;
    return { mesh, flash, life: 0 };
  });
  const random = randomSource(513319);
  let sparkCursor = 0, dustCursor = 0, boltCursor = 0, rippleCursor = 0;
  const up = new T.Vector3(0, 1, 0), slope = new T.Vector3();

  function put(kind, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, hex = 0xffffff) {
    const mesh = meshes[kind];
    if (mesh.count === pools[kind][0]) return;
    object.position.set(x,y,z);
    object.scale.set(sx,sy,sz);
    object.rotation.set(rx,ry,rz);
    object.updateMatrix();
    const i = mesh.count++;
    mesh.setMatrixAt(i,object.matrix);
    if (kind === 'puff') mesh.setColorAt(i,color.setHex(hex));
  }
  function strand(kind, x, y, z, nx, ny, nz, width) {
    const batch = meshes[kind];
    if (batch.count >= pools[kind][0]) return;
    slope.set(nx-x,ny-y,nz-z);
    object.position.set((x+nx)*.5,(y+ny)*.5,(z+nz)*.5);
    object.scale.set(width,slope.length()+.05,width);
    object.quaternion.setFromUnitVectors(up,slope.normalize());
    object.updateMatrix();
    batch.setMatrixAt(batch.count++,object.matrix);
  }

  function addBurst(x, z, count, colorHex, large = false, kind = 'puff', y = .32) {
    for (let i = 0; i < count; i++) {
      const p = dust[dustCursor++ % dust.length], a = random()*Math.PI*2;
      const speed = (.8 + random()*2.3) * (large ? 1.7 : 1);
      p.life = p.total = (.33 + random()*.25) * (large ? 1.55 : 1);
      p.x = x; p.z = z; p.y = y;
      p.dx = Math.cos(a)*speed; p.dz = Math.sin(a)*speed; p.dy = 1.8 + random() * (large ? 5 : 2);
      p.size = (.14 + random()*.18) * (large && kind === 'puff' ? 2.3 : 1);
      p.color = colorHex; p.kind = kind;
    }
  }
  function ripple(x,z,radius,hex) {
    const r = ripples[rippleCursor++ % ripples.length];
    r.life = r.total = hex === gold ? .27 : .18;
    r.radius = radius;
    r.fixed = hex === gold;
    r.endsAt = performance.now() + 180;
    r.mesh.position.set(x,.064,z);
    r.mesh.material.color.setHex(hex);
    r.mesh.visible = true;
    r.flash.position.set(x,.059,z);
    r.flash.scale.set(radius,1,radius);
    r.flash.material.color.setHex(hex);
    r.flash.visible = true;
  }

  const shader = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      danger: {value: new T.Color(coral)}, progress: {value:0}, radius: {value:1},
      span: {value:0}, light: {value:new T.Color(0xff8a6e)},
      cream: {value:new T.Color(0xffead3)}, bounds: {value:new T.Vector2()}, isLine: {value:0}, impact: {value:0}
    },
    vertexShader: `
      varying vec2 p;
      uniform vec2 bounds;
      void main(){
        p = vec2(position.x, position.z) * bounds;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 danger, light, cream;
      uniform float progress, radius, span, isLine, impact;
      void main(){
        vec2 delta = vec2(p.x, p.y - clamp(p.y, -.5*span, .5*span));
        float d = length(delta);
        float aa = max(fwidth(d), .008);
        float shape = 1. - smoothstep(radius-aa, radius, d);
        float outer = smoothstep(radius-.13-aa, radius-.13+aa, d);
        float lineFill = progress * (span+2.*radius) - (.5*span+radius);
        float f = isLine > .5 ? 1.-smoothstep(lineFill-aa,lineFill+aa,p.y)
                             : 1.-smoothstep(radius*progress-aa,radius*progress+aa,d);
        float v = p.y+.5*span;
        float chevron = 1.-smoothstep(.045,.10,abs(mod(v + .72*abs(p.x), 1.08)-.49));
        chevron *= (1.-smoothstep(radius*.63,radius*.72,abs(p.x))) * step(0.,v) * step(v,span);
        float inner = 1.-smoothstep(.018,.058+aa,abs(d-(radius-.16)));
        float strong = max(f,chevron*isLine*.70);
        vec3 waiting = mix(light,vec3(1.,.115,.32),.34);
        vec3 hue = mix(waiting,danger,max(outer,strong));
        hue = mix(hue,cream,inner*.94);
        float opacity = max(max(outer,inner),mix(.76,.91,strong));
        float wake = mix(1.,smoothstep(-radius,.32,v-progress*span),impact*isLine);
        gl_FragColor = vec4(hue,shape*opacity*wake);
        #include <colorspace_fragment>
      }`
  });
  const warning = new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2), shader);
  warning.frustumCulled = false;
  scene.add(warning);
  const ball = new T.Mesh(orb, plainCoral);
  ball.scale.setScalar(.32);
  scene.add(ball);
  const stars = disk(scene, flat(gold, .37), .975);
  stars.scale.set(2.6, 1, 2.6);
  let toss = 0;

  return {
    put,
    reset() {
      for (const pool of [sparks,dust,bolts,ripples]) for (const p of pool) {
        p.life = 0;
        if (p.mesh) p.mesh.visible = false;
        if (p.flash) p.flash.visible = false;
      }
      toss = 0;
    },
    event(e, run) {
      switch (e.type) {
        case 'fire':
        case 'spark2': {
          const p = sparks[sparkCursor++ % sparks.length];
          p.x = e.x; p.z = e.z; p.tx = e.tx; p.tz = e.tz;
          p.height = run.enemies.find(enemy => enemy.id === e.targetId)?.type === 'boss' ? 1.65 : .59;
          p.y = e.type === 'fire' ? 1.1 : .62;
          p.life = .087;
          p.delay = e.type === 'spark2' ? .087 : 0;
          break;
        }
        case 'death':
          addBurst(e.x,e.z,e.enemy === 'boss' ? 32 : 6,colors[e.enemy],e.enemy === 'boss');
          if (e.enemy === 'boss') ripple(e.x,e.z,4.5,gold);
          break;
        case 'spawn': addBurst(e.x,e.z,5,0xb49fbf,false,'dust',.12); break;
        case 'thunder': {
          const b = bolts[boltCursor++ % bolts.length];
          b.x = e.x; b.z = e.z; b.life = .19;
          b.offset = random() * Math.PI * 2;
          ripple(e.x,e.z,e.radius,gold);
          addBurst(e.x,e.z,8,gold,false,'star',.2);
          break;
        }
        case 'slam':
        case 'blast':
          ripple(e.x,e.z,e.radius + run.tuning.heroRadius,coral);
          addBurst(e.x,e.z,e.type === 'slam' ? 18 : 8,0xdad0c2,false,'white',.06);
          break;
        case 'dash': toss = .25; break;
        case 'chosen': addBurst(run.hero.x,run.hero.z,13,gold,false,'star',.55); break;
        case 'won': addBurst(run.hero.x,run.hero.z,38,gold,true,'star',.85); break;
      }
    },
    begin() { for (const kind of kinds) meshes[kind].count = 0; },
    update(run, x, z, clock, dt, ready, reduced) {
      for (const p of sparks) {
        if (p.life <= 0) continue;
        if (p.delay > 0) {
          p.delay -= dt;
          continue;
        }
        const t = Math.min(1,1-(p.life-dt*.5)/.087);
        const sx = lerp(p.x,p.tx,t), sy = lerp(p.y,p.height,t)+Math.sin(t*Math.PI)*.17, sz = lerp(p.z,p.tz,t);
        const span = Math.min(t,.78/Math.max(.78,Math.hypot(p.tx-p.x,p.tz-p.z)));
        const u = t-span;
        put('comet',sx,sy,sz,.14,.14,.14);
        if (span > .01) strand('tail',sx,sy,sz,lerp(p.x,p.tx,u),lerp(p.y,p.height,u)+Math.sin(u*Math.PI)*.17,lerp(p.z,p.tz,u),.11);
        p.life -= dt;
        if (p.life <= 0) addBurst(p.tx,p.tz,4,gold,false,'star',p.height);
      }
      for (const p of dust) {
        if (p.life <= 0) continue;
        const t = p.total-p.life, u = t / p.total;
        const size = p.size * (1 - u*u) * Math.min(1,.56+u*4);
        put(p.kind,p.x+p.dx*t,Math.max(.10,p.y+p.dy*t-(p.kind === 'star' ? 4.3 : 6.8)*t*t),
          p.z+p.dz*t,size,size*.96,size,t*5,t*7,0,p.color);
        p.life -= dt;
      }
      for (const b of bolts) {
        if (b.life <= 0) continue;
        let bx = b.x, by = .14, bz = b.z;
        const dx = Math.cos(b.offset), dz = Math.sin(b.offset);
        for (let j = 1; j <= 7; j++) {
          const drift = j*.22 + (j%2 ? -.85 : .88);
          const nx = b.x + dx*drift, ny = j*1.9, nz = b.z + dz*drift;
          const width = (.21 + j*.026)*Math.min(1,b.life*15);
          strand('bolt',nx,ny,nz,bx,by,bz,width);
          put('comet',bx,by,bz,width*.66,width*.66,width*.66);
          bx = nx; by = ny; bz = nz;
        }
        b.life -= dt;
      }
      for (const r of ripples) {
        if (!r.mesh.visible) continue;
        r.life = r.fixed ? r.life - dt : (r.endsAt - performance.now()) / 1000;
        const t = Math.max(0, r.life / r.total);
        r.mesh.material.opacity = t*.68;
        const s = r.fixed ? r.radius : r.radius * (1 - .72*t*t);
        r.mesh.scale.set(s,1,s);
        r.mesh.visible = r.life > 0;
        r.flash.material.opacity = Math.max(0,t-.74)*1.65;
        r.flash.visible = t > .74;
      }
      for (const mark of run.marks) {
        if (mark.delay > 0) continue;
        const t = Math.min(1,mark.time/mark.duration), s = .25+.34*t;
        const wobble = reduced ? 0 : Math.sin(clock*18+mark.id) * .17;
        const y = .16+.28*t;
        put('puff',mark.x,.09,mark.z,s*1.29,.15,s*1.04,0,wobble,0,0xad92bb);
        put('puff',mark.x,y*.50,mark.z,s,y*.70,s*.83,0,0,wobble,0xc1a0d5);
        if (t > .30) for (const side of [-1,1]) {
          const ex = mark.x + side*s*.41;
          const ey = y + side*wobble*.14;
          put('white',ex,ey,mark.z+s*.52,.115,.119,.070,-.70);
          put('pupils',ex,ey+.042,mark.z+s*.52+.048,.052,.057,.032,-.70);
        }
      }
      stars.visible = !ready && !!run.cards.stars;
      if (stars.visible) {
        const r = run.tuning.starRadius;
        stars.position.set(x,.035,z);
        stars.scale.set(r,1,r);
        for (let i = 0; i < 5; i++) {
          const a = clock*2.6 + i*Math.PI*2/5;
          const height = .50+Math.sin(a*2)*.07;
          put('star',x+Math.cos(a)*r,height,z+Math.sin(a)*r,.37,.37,.37,-.60,0,.19*Math.sin(a*2));
          if (!reduced) for (let j = 1; j <= 2; j++) {
            const t = a - .12*j;
            put('streak',x+Math.cos(t)*r,height,z+Math.sin(t)*r,.11/j,.08/j,.27/j,0,-t);
          }
        }
      }
      const trails = run.trails;
      for (let i = 0; i < trails.length; i++) {
        const first = trails[i];
        let last = first;
        while (i+1 < trails.length && last.time-trails[i+1].time < .018 &&
          last.x1 === trails[i+1].x0 && last.z1 === trails[i+1].z0) last = trails[++i];
        const dx = last.x1-first.x0, dz = last.z1-first.z0;
        const length = Math.hypot(dx,dz), angle = Math.atan2(dx,dz);
        const width = run.tuning.fireHalfWidth;
        put('scorch',(first.x0+last.x1)*.5,.031,(first.z0+last.z1)*.5,width*2,1,length+width*2,0,angle);
        const strip = meshes.scorch;
        const fade = Math.max(0,1 - first.time/first.duration);
        if (strip.count) strip.setColorAt(strip.count-1,color.setRGB(Math.min(1,fade*2),1,1));
        const count = Math.max(1,Math.ceil(length/.63));
        for (let j = 0; j < count; j++) {
          const t = (j+.5)/count, dec = Math.max(0,1-lerp(first.time,last.time,t)/first.duration);
          const variation = Math.cos(j*2.67), side = width*(j % 2 ? -1 : 1)*(.43+.09*variation);
          const size = (.40 + .09*variation)*Math.sqrt(dec);
          const flicker = reduced ? .96 : .94 + .06*Math.sin(j*2.4+clock*16);
          put('fire',lerp(first.x0,last.x1,t)+Math.cos(angle)*side,.040,
            lerp(first.z0,last.z1,t)-Math.sin(angle)*side,size*width,(1.02+.20*variation)*flicker*dec,
            size,0,angle,variation*.17);
        }
      }
      const h = run.hero;
      toss = Math.max(0,toss-dt);
      if (!reduced && toss && (h.dashing || toss > .045)) {
        for (let j = 0; j < 6; j++) {
          const span = j*.31;
          put('streak',x-h.fx*span,.36-j*.037,z-h.fz*span,.17-j*.018,.17-j*.021,.49,
            0,Math.atan2(h.fx,h.fz));
        }
      }
      const threat = run.threat;
      ball.visible = !!threat && threat.kind === 'ball' && !threat.active;
      warning.visible = !!threat;
      if (threat) {
        const line = threat.kind === 'line';
        const span = line ? threat.length : 0;
        const radius = (line ? threat.width/2 : threat.radius) + run.tuning.heroRadius;
        const u = Math.min(1,(threat.time + (dt > 0 ? dt*.6 : 0))/Math.max(.001,threat.duration));
        const dims = shader.uniforms;
        dims.progress.value = threat.active && !line ? 1 : u;
        dims.impact.value = Number(threat.active);
        dims.radius.value = radius;
        dims.span.value = span;
        dims.isLine.value = Number(line);
        dims.bounds.value.set(radius*2,span+radius*2);
        warning.scale.set(dims.bounds.value.x,1,dims.bounds.value.y);
        warning.rotation.y = line ? Math.atan2(threat.dx,threat.dz) : 0;
        warning.position.set(threat.x+threat.dx*span*.5,.051,threat.z+threat.dz*span*.5);
        if (ball.visible) {
          const flight = Math.max(0,u-.075)/.925;
          const bx = T.MathUtils.lerp(threat.fromX,threat.x,flight);
          const bz = T.MathUtils.lerp(threat.fromZ,threat.z,flight);
          ball.visible = flight > 0;
          ball.position.set(bx,.29+Math.sin(flight*Math.PI)*3.3+.76*(1-flight),bz);
          if (ball.visible) put('shade',bx,.037,bz,.36-flight*.10,1,.36-flight*.10);
        }
      }
    },
    end() {
      for (const kind of kinds) if (meshes[kind].count) meshes[kind].instanceMatrix.needsUpdate = true;
      if (meshes.puff.count) meshes.puff.instanceColor.needsUpdate = true;
      if (meshes.scorch.count) meshes.scorch.instanceColor.needsUpdate = true;
    }
  };
}
