// The storm: rain round the eye in one draw, lightning on a slow uneven beat, a bolt far over the sea.
import * as THREE from 'three';
import { shared } from '../../light.js';

let flashes = 0;              // ids of flashes stay unique across loads of the stage: sound answers each id once
const MOST = 5000;            // drops on the top tier; each tier takes its share (tiers.js: rain)
const BOX = [34, 24, 34];

function makeRain() {
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0, -.5, 0), seeds = new Float32Array(MOST * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uStorm: shared.uStorm, uBox: { value: new THREE.Vector3(...BOX) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
attribute vec3 aSeed; uniform float uTime; uniform vec3 uBox; varying float vA; varying float vX;
void main() {
  vec3 fall = vec3(-3.2, -19., 2.4);                         // the wind comes off the sea from the south-west
  vec3 p = mod(aSeed * uBox + fall * uTime * (.85 + aSeed.y * .3) - cameraPosition, uBox) - uBox * .5 + cameraPosition;
  vec3 along = normalize(fall), e = normalize(cameraPosition - p), side = normalize(cross(along, e));
  float far = length(cameraPosition - p);
  p += side * position.x * .03 * (1. + far * .06) - along * position.y * (.55 + aSeed.z * .35);
  vX = position.x * 2.;
  vA = smoothstep(.6, 3., far) * smoothstep(17., 9., far);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
    fragmentShader: /* glsl */`
uniform float uStorm; varying float vA; varying float vX;
void main() { float a = vA * (1. - abs(vX)) * (.42 + uStorm * .9); gl_FragColor = vec4(vec3(.55, .65, .85) * a, 1.); }`
  });
  const mesh = new THREE.InstancedMesh(geometry, material, MOST);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return mesh;
}

function makeBolt() {
  // A jagged ribbon from the clouds down to the sea, with one fork.
  const at = [], index = [];
  const strand = (points, width) => {
    const first = at.length / 3;
    points.forEach(([x, y], i) => { const w = width * (1 - i / points.length * .7); at.push(x - w, y, 0, x + w, y, 0); });
    for (let i = 0; i < points.length - 1; i++) { const a = first + i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  };
  const main = [];
  let x = 0;
  for (let y = 0; y >= -1; y -= .06) { main.push([x, y]); x += (Math.random() - .5) * .16; }
  strand(main, .012);
  const fork = [main[6]];
  for (let i = 1; i < 7; i++) fork.push([fork[i - 1][0] + .03 + Math.random() * .06, fork[i - 1][1] - .05]);
  strand(fork, .007);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.4, 3), side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  return mesh;
}

/** cue(e): the stage's report of a flash, for thunder. */
export function makeStorm(cue) {
  const rain = makeRain(), bolt = makeBolt(), group = new THREE.Group();
  group.add(rain, bolt);
  let next = 3.5, flash = -1, strength = 1;
  return {
    group,
    update(frame, calm, camera) {
      rain.count = Math.round(MOST * (frame.tier?.rain ?? .5) * (frame.detail ?? 1));
      next -= frame.real;
      if (next <= 0) {
        // Never faster than three a second; with reduced motion softer and single.
        flash = 0;
        strength = calm ? .2 : .35 + Math.random() * .3;
        next = 4.5 + Math.random() * 7 + (Math.random() < .2 ? .45 : 0);
        const a = Math.PI * (.15 + Math.random() * .9), far = 260 + Math.random() * 200;
        bolt.position.set(camera.position.x + Math.cos(a) * far, 160, camera.position.z + Math.sin(a) * far);
        bolt.scale.set(160, 170, 1);
        bolt.lookAt(camera.position.x, 160, camera.position.z);
        cue({ type: 'flash', id: ++flashes, x: bolt.position.x, z: bolt.position.z });
      }
      let storm = 0;
      if (flash >= 0) {
        flash += frame.real;
        // Two quick pulses and a slow tail, under a third of a second in all.
        const t = flash;
        storm = calm ? Math.max(0, 1 - t / .3) : Math.max(0, 1 - t / .07) + (t > .11 ? Math.max(0, 1 - (t - .11) / .22) * .8 : 0);
        storm *= strength;
        if (t > .34) flash = -1;
      }
      shared.uStorm.value = storm;
      bolt.visible = storm > .15 && !calm;
    },
    dispose() { rain.geometry.dispose(); rain.material.dispose(); bolt.geometry.dispose(); bolt.material.dispose(); }
  };
}
