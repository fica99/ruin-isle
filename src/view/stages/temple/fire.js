// Every fire of the temple in one draw: braziers, the four fires on the island and their reflections, smoke where one dies.
// A flame is a card that turns to the eye round its own up axis. Its shape and value carry it, so it reads without glow.
import * as THREE from 'three';
import { NOISE, shared } from '../../light.js';

const VERTEX = /* glsl */`
attribute vec4 aFire;          // size, seed, kind (0 flame, 1 reflection, 2 smoke, 3 glow on the land), how pale a smoke is
attribute float aLife;
uniform float uTime; varying vec2 vUv; varying vec3 vFire; varying float vLife; varying vec3 vAt; varying float vPale;
void main() {
  vUv = uv; vFire = aFire.xyz; vLife = aLife; vPale = aFire.w;
  vec3 base = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
  vec3 e = cameraPosition - base; vec3 side = normalize(vec3(e.z, 0., -e.x));
  float size = aFire.x, tall = aFire.z > 2.5 ? 0. : aFire.z > 1.5 ? size * 2.2 : aFire.z > .5 ? size * 3.4 : size * 1.9;
  vec3 p = base + side * (uv.x - .5) * size + vec3(0., uv.y * tall, 0.);
  // A reflection lies on the water and runs from the fire towards the eye.
  if (aFire.z > .5 && aFire.z < 1.5) p = base + side * (uv.x - .5) * size * (1. - uv.y * .5) + normalize(vec3(e.x, 0., e.z)) * uv.y * tall;
  // The glow a fire casts on the land round it: a disc lying on the ground.
  if (aFire.z > 2.5) p = base + vec3((uv.x - .5) * size, 0., (uv.y - .5) * size);
  if (aFire.z > 1.5 && aFire.z < 2.5) p += side * sin(uTime * .7 + aFire.y * 9. + uv.y * 2.) * size * .3 * uv.y;
  vAt = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;

const FRAGMENT = /* glsl */`
uniform float uTime; uniform float uStorm; varying vec2 vUv; varying vec3 vFire; varying float vLife; varying vec3 vAt; varying float vPale;
${NOISE}
void main() {
  float seed = vFire.y, kind = vFire.z;
  if (kind > 2.5) {
    float r = length(vUv - .5) * 2.;
    float a = pow(max(1. - r, 0.), 2.2) * vLife * (.75 + .25 * vnoise(vec2(uTime * 2.3 + seed * 9., 0.)));
    if (a < .005) discard;
    gl_FragColor = vec4(vec3(1., .42, .12) * a * .55, 0.);
    return;
  }
  if (kind > 1.5) {
    // Smoke: a dark column that leans away and thins as it rises.
    float n = fbm(vec2(vUv.x * 3. + seed * 7., vUv.y * 2.5 - uTime * .45));
    float body = smoothstep(.5, .15, abs(vUv.x - .5) * (1.3 - vUv.y * .5) + (n - .5) * .35) * smoothstep(0., .15, vUv.y) * smoothstep(1., .4, vUv.y);
    float a = body * vLife * .7;
    if (a < .02) discard;
    // Darker than the night behind it, warm at the foot while embers still glow there; premultiplied like the flames.
    vec3 c = mix(vec3(.16, .05, .012) * vLife, vec3(.034, .038, .052) * (1. + vPale), smoothstep(0., .35, vUv.y)) + vec3(.2, .25, .4) * uStorm * .25;
    gl_FragColor = vec4(c * a, a);
    return;
  }
  float y = vUv.y, t = uTime * (1.9 + seed * .8);
  // Tongues: the body sways and is torn at the top by noise that rises faster than the flame.
  float sway = (vnoise(vec2(seed * 31., y * 1.6 - t * .6)) - .5) * .30 * y;
  float tear = fbm(vec2(vUv.x * 3.2 + seed * 13., y * 2.4 - t * 1.4)) + (vnoise(vec2(vUv.x * 9. - seed * 5., y * 6. - t * 2.6)) - .5) * .5;
  float width = mix(.44, .10, pow(y, .7)) * (.7 + .4 * vLife);
  float d = abs(vUv.x - .5 - sway) / max(width, .001);
  float shape = 1. - d + (tear - .5) * (1.1 + y * 2.6) - smoothstep(.3, 1., y) * .8;
  if (kind > .5) shape = (1. - abs(vUv.x - .5) * 2.4 - y * .8) * (.4 + .9 * vnoise(vec2(vUv.x * 3., vUv.y * 22. - uTime * 1.5))) * smoothstep(0., .06, vUv.y);
  shape *= step(.001, vLife);
  if (shape < .02) discard;
  float core = smoothstep(.45, .85, shape) * (1. - y * .6);
  vec3 c = mix(vec3(.85, .16, .03), vec3(1.6, .72, .16), smoothstep(.05, .45, shape));
  c = mix(c, vec3(2.1, 1.7, .9), core);
  float a = smoothstep(.02, .2, shape) * min(vLife * 1.5, 1.);
  if (kind > .5) a *= .55;
  gl_FragColor = vec4(c * a, a);
}`;

/** fires: [{ x, y, z, size, kind }]. Returns the mesh and life(i, value) to set how strongly each burns. */
export function makeFires(list) {
  const geometry = new THREE.PlaneGeometry(1, 1).translate(.5, .5, 0);
  geometry.setAttribute('aFire', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f, i) => [f.size, (i * .37) % 1, f.kind ?? 0, f.pale ?? 0])), 4));
  const life = new THREE.InstancedBufferAttribute(new Float32Array(list.map(f => f.life ?? 1)), 1);
  life.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aLife', life);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uStorm: shared.uStorm }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, side: THREE.DoubleSide,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
  });
  const mesh = new THREE.InstancedMesh(geometry, material, list.length), m = new THREE.Matrix4();
  list.forEach((f, i) => mesh.setMatrixAt(i, m.makeTranslation(f.x, f.y, f.z)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return {
    mesh, values: life.array,
    changed() { life.needsUpdate = true; },
    dispose() { geometry.dispose(); material.dispose(); }
  };
}
