// Light from the mirrors and the temple, and dust and leaves from the island.
import * as THREE from 'three';
import { NOISE } from '../../light.js';
import { burst, glowing, rand, GOLD, PALE } from '../../effects.js';
import { FLOOR, PLACES } from './land.js';
import { BEAM_Y } from './ruins.js';

// ---------------------------------------------------------------- the beam
function makeBeam(shared) {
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
  let shown;
  return {
    group, end: new THREE.Vector3(),
    update(points) {
      if (points === shown) return;
      shown = points;
      for (let i = 0; i < strips.length; i++) {
        const strip = strips[i], a = points[i], b = points[i + 1];
        strip.visible = !!b;
        if (!b) continue;
        const l = Math.hypot(b.x - a.x, b.z - a.z);
        strip.position.set(a.x, BEAM_Y, a.z);
        strip.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        strip.scale.set(1, 1, Math.max(.01, l));
      }
      const last = points[points.length - 1];
      this.end.set(last.x, BEAM_Y, last.z);
    }
  };
}

export function makeMeadowEffects({ effects, shared, rig }, ruins) {
  const { bits, dust, sparks, stones, leaves, makeShaft } = effects, beam = makeBeam(shared), group = new THREE.Group();
  const temple = makeShaft(0xffb45e, 13, 95), chest = makeShaft(0xffc46a, 2.4, 4.6), first = makeShaft(0xffa838, 13, 150, .7);
  temple.mesh.position.set(PLACES.temple.x, PLACES.temple.y + 14, PLACES.temple.z);
  group.add(first.mesh, beam.group, temple.mesh, chest.mesh);
  ruins.lampAt(0, first.mesh.position);
  const trail = [[0, 0]];
  const spark = { vx: 0, vy: 0, vz: 0, size: .13, life: .35, color: GOLD, fall: 3 };
  let power = 0, step = 0, chestGlow = 0;
  return {
    group,
    reset() { chestGlow = 0; first.uniforms.uPower.value = 0; },
    event(e) {
      switch (e.type) {
        case 'mirror': sparks(e.x, BEAM_Y, e.z, 9, PALE, 4); dust(e.x, BEAM_Y - 1, e.z, 4, .9, .25); break;
        case 'fed': { const p = e.name === 'eye' ? PLACES.eye : PLACES[`mirror${e.name}`]; if (p) { sparks(p.x, BEAM_Y, p.z, 16, GOLD, 4.5); bits.add('star', p.x, BEAM_Y, p.z, { size: 2.4, life: .3, color: GOLD }); } break; }
        case 'chest': chestGlow = 1; chest.mesh.position.set(e.x, FLOOR + .5, e.z); burst(22, a => bits.add('spark', e.x + Math.cos(a) * .4, FLOOR + .7, e.z + Math.sin(a) * .25, { vx: Math.cos(a) * .8, vy: rand(1.2, 4), vz: Math.sin(a) * .8, size: rand(.08, .2), life: rand(.6, 1.5), color: GOLD, drag: 1.4 })); break;
        case 'wake': rig.shake(.5); dust(PLACES.statue.x, FLOOR, PLACES.statue.z, 20, 3.4, .8); stones(PLACES.statue.x, FLOOR + 1.6, PLACES.statue.z, 14); break;
        case 'gate': if (!e.open) rig.shake(.45); break;
        case 'solved': rig.shake(.25); break;
      }
    },
    update(run, { hero, time, dt, real }) {
      const { x, y, z } = hero, h = run.hero, moving = h.state === 'move' ? Math.hypot(h.vx, h.vz) : 0;
      const won = first.uniforms.uPower;
      won.value += ((run.stepName === 'end' ? 1.9 : 0) - won.value) * (1 - Math.exp(-(run.stepName === 'end' ? .8 : 9) * dt));
      first.mesh.visible = won.value > .01;
      beam.group.visible = run.stepName !== 'warden' && run.stepName !== 'end';
      beam.update(run.story.beam.points);
      if (dt > 0 && Math.random() < dt * 22 && beam.group.visible) {
        const p = beam.end, a = rand(6.28);
        spark.vx = Math.cos(a) * 1.4; spark.vy = rand(-.4, 1.6); spark.vz = Math.sin(a) * 1.4;
        bits.add('spark', p.x, p.y, p.z, spark);
      }
      const front = run.gates.front === 'opening', t = run.gateTick.front / 60;
      if (dt > 0 && front && t > .2 && Math.random() < dt * 60) dust(rand(-2, 2), FLOOR, 2.5, 1, 1, .6);
      power += (.75 - power) * (1 - Math.exp(-.9 * dt));
      temple.uniforms.uPower.value = power * (.9 + .1 * Math.sin(time * .8));
      chestGlow = Math.max(0, chestGlow - real * (run.status === 'choosing' ? 0 : .9));
      chest.uniforms.uPower.value = chestGlow * 1.5;
      chest.mesh.visible = chestGlow > 0;
      // Feet in the grass and dust of the path.
      if (moving && dt > 0) {
        step += dt * moving;
        if (step > 1.6) {
          step = 0;
          if (z > 3) { trail[0][0] = x + rand(-.2, .2); trail[0][1] = z + rand(-.2, .2); leaves(trail, 0, 0); }
          else dust(x, y, z, 1, .4, .18);
        }
      }
    }
  };
}
