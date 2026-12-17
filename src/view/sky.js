// Paint the clouds once and tint their dome with the live light.
import * as THREE from 'three';
import { fbm, smoothstep } from '../geometry.js';
import { AIR, NOISE, shared } from './light.js';
import { air } from './mood.js';

const CLOUDS = /* glsl */`
varying vec2 vUv;
${NOISE}
uniform vec2 uSunAt;
uniform vec3 uHot, uHotSun, uMid, uMidSun, uDark, uDarkSun, uCover;
// Loop bounds from a uniform keep the compiler from unrolling everything: on Windows that took seconds.
uniform int uOne;
float puffs(vec2 p) {                       // rounded cells, the shape of a cumulus head
  vec2 i = floor(p), f = fract(p); float d = 1.;
  for (int y = -uOne; y <= uOne; y++) for (int x = -uOne; x <= uOne; x++) {
    vec2 g = vec2(x, y), o = hash2(i + g) * .8 + .1;
    d = min(d, length(g + o - f));
  }
  return 1. - d;
}
float billow(vec2 p) {
  const float S[4] = float[4](1., 2.1, 4.3, 8.7), O[4] = float[4](0., 5., 9., 0.), W[4] = float[4](.52, .27, .14, .07);
  float s = 0.;
  for (int k = 0; k < uOne * 4; k++) s += puffs(p * S[k] + O[k]) * W[k];
  return s;
}
// One bank of cloud: x runs round the horizon, y is elevation. Flat base, heaped top.
float bank(vec2 p, float base, float tall, float scale, float seed, float cover) {
  float hump = vnoise(vec2(p.x * scale * .38 + seed, seed)) * .65 + vnoise(vec2(p.x * scale * 1.1 + seed, seed + 4.)) * .35;
  float top = base + tall * smoothstep(1. - cover, 1.05, hump + .12 + (puffs(vec2(p.x * scale * .8 + seed, seed)) - .6) * .35);
  float y = (p.y - base) / max(top - base, .001);
  float round_ = 1. - y * y;
  float d = round_ * .62 + .30 * smoothstep(.75, .25, y) * smoothstep(.30, .65, (top - base) / tall) + (billow(vec2(p.x * scale, p.y * scale * 1.15) + seed) - .56) * .95;
  // Past the south the heaps shrink away, so the two ends of the painting can overlap.
  d -= 1.1 * smoothstep(2.95, 3.55, abs(p.x));
  return (d - .7 * smoothstep(.50, .12, (top - base) / tall)) * smoothstep(-.10, .12, y) * step(base + .004, top);
}
vec4 layer(vec2 p, float base, float tall, float scale, float seed, float cover, vec3 litC, vec3 midC, vec3 darkC) {
  float d = bank(p, base, tall, scale, seed, cover);
  float a = smoothstep(.20, .30, d);
  if (a <= 0.) return vec4(0.);
  vec2 to = normalize(uSunAt - p + vec2(0., .12));
  float around[2];
  for (int k = 0; k < uOne * 2; k++) around[k] = bank(p + to * (k == 0 ? .05 : .12) * 8. / scale, base, tall, scale, seed, cover);
  float near = around[0], far = around[1];
  float light = smoothstep(-.18, .34, (d - near) * 1.1 + (d - far) * .6 + .06);
  float rise = smoothstep(base, base + tall, p.y);
  vec3 c = mix(darkC, midC, smoothstep(.12, .55, light + rise * .25));
  c = mix(c, litC, smoothstep(.50, .82, light + rise * .12));
  c += litC * .5 * (1. - smoothstep(.22, .40, d)) * exp(-length((uSunAt - p) * vec2(.8, 1.)) * 1.6);   // bright hem near the sun
  return vec4(c, a);
}
vec4 paint(vec2 p) {
  float sunny = exp(-length((uSunAt - p) * vec2(.55, .9)) * .9);
  vec3 hot = mix(uHot, uHotSun, sunny), mid = mix(uMid, uMidSun, sunny), dark = mix(uDark, uDarkSun, sunny);
  vec4 sum = vec4(0.);
  // High feathers first, then three heaps, nearest last.
  float wisps = smoothstep(.50, .85, fbm(vec2(p.x * 2.1 + p.y * 1.6, p.y * 9. - p.x * .8) + vec2(0., fbm(p * 3.) * 1.6))) * smoothstep(.30, .55, p.y) * (1. - smoothstep(.95, 1.3, p.y));
  sum = vec4(mix(mid, hot, .75), wisps * .50 * smoothstep(3.49, 2.79, abs(p.x)));
  const vec4 BANKS[3] = vec4[3](vec4(.085, .20, 5.5, 3.1), vec4(.035, .34, 3.6, 11.7), vec4(.42, .17, 4.2, 27.3));
  for (int k = 0; k < uOne * 3; k++) {
    vec4 b = BANKS[k];
    vec4 l = k == 0 ? layer(p, b.x, b.y, b.z, b.w, uCover.x, mix(hot, mid, .35), mix(mid, dark, .2), mix(dark, mid, .35))
      : layer(p, b.x, b.y, b.z, b.w, k == 1 ? uCover.y : uCover.z, k == 1 ? hot : hot * 1.04, mid, dark);
    sum = mix(sum, vec4(l.rgb, 1.), l.a * (k == 0 ? .85 : .95));
  }
  return sum;
}
void main() {
  vec2 p = vec2((vUv.x - .5) * 6.28318, vUv.y * 1.5708);
  // Both ends of the painting run on past the south, one lies over the other: the east end on top.
  vec4 ends[2];
  for (int k = 0; k < (abs(p.x) > 2.7 ? uOne * 2 : uOne); k++) ends[k] = paint(p - vec2(float(k) * sign(p.x) * 6.28318, 0.));
  vec4 clouds = ends[0];
  if (abs(p.x) > 2.7) {
    vec4 far = ends[1];
    if (p.x < 0.) { far = clouds; clouds = ends[1]; }
    clouds = vec4(mix(far.rgb, clouds.rgb, clouds.a / max(clouds.a + far.a * (1. - clouds.a), 1e-4)), clouds.a + far.a * (1. - clouds.a));
  }
  gl_FragColor = vec4(sqrt(max(clouds.rgb, 0.) * .5), clouds.a);
}`;

function paintClouds(renderer, mood, phone) {
  // Keep more of the dark cloud tones in the byte texture.
  const target = new THREE.WebGLRenderTarget(phone ? 2816 : 4096, phone ? 704 : 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
  const sun = new THREE.Vector3(...mood.sun).normalize();
  const sunAt = new THREE.Vector2(Math.atan2(sun.x, -sun.z), Math.asin(sun.y));
  const uniforms = { uSunAt: { value: sunAt }, uOne: { value: 1 } };
  for (const key of ['hot', 'hotSun', 'mid', 'midSun', 'dark', 'darkSun', 'cover']) {
    uniforms['u' + key[0].toUpperCase() + key.slice(1)] = { value: new THREE.Vector3(...mood.clouds[key]) };
  }
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: CLOUDS, depthTest: false
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(before);
  quad.material.dispose();
  quad.geometry.dispose();
  return target;
}

export function makeSky(renderer, mood, phone) {
  const clouds = paintClouds(renderer, mood, phone);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...air, uClouds: { value: clouds.texture }, uTime: shared.uTime },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
varying vec3 vDir; uniform sampler2D uClouds; uniform float uTime;
uniform vec3 uCloudTint, uDiscColor; uniform vec2 uDisc; uniform vec4 uCloudBlend;
${AIR}
void main() {
  vec3 d = normalize(vDir), c = skyColor(d);
  float s = dot(d, uSun);
  c += uDiscColor * smoothstep(uDisc.x, uDisc.y, s);
  vec2 uv = vec2(atan(d.x, -d.z) / 6.28318 + .5 - uTime * .00012, asin(d.y) / 1.5708);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  // Take the short way across the wrap, with the same one-level mip bias.
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  if (d.y > 0.) {
    vec4 k = textureGrad(uClouds, uv, dx * .5, dy * .5);
    c = mix(c, mix(k.rgb * k.rgb * 2. * uCloudTint + uStormColor * uStorm, c, uCloudBlend.x + uCloudBlend.y * (1. - smoothstep(0., uCloudBlend.z, d.y))), k.a * smoothstep(0., uCloudBlend.w, d.y));
  }
  gl_FragColor = vec4(c, 1.);
}`
  }));
  dome.frustumCulled = false;
  dome.renderOrder = 5;                                   // after the solid world, so most of it is never drawn
  return { dome, dispose() { clouds.dispose(); } };
}

// Rock islands round the horizon and the hill that carries the temple. Height is a function, so every one has its own outline.
export async function makeIsland(breathe, cx, cz, rx, rz, tall, seed, flat = .35, detail = 72, trim = false) {
  const geometry = new THREE.PlaneGeometry(2.5, 2.5, detail, detail).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (i % (detail + 1) === 0) await breathe();
    const x = p.getX(i), z = p.getZ(i);
    const r = Math.hypot(x, z) + (fbm(x * 2.2 + seed, z * 2.2) - .5) * .55;
    const body = smoothstep(1, flat, r);
    const steps = body * 4 + fbm(x * 5 + seed, z * 5) * .8, terrace = (Math.floor(steps) + smoothstep(.25, .8, steps % 1)) / 4.6;
    const y = (body * .45 + terrace * .55) * tall + (fbm(x * 9 + seed, z * 9) - .5) * tall * .10 * body - (1 - body) * 4;
    p.setXYZ(i, cx + x * rx, y, cz + z * rz);
  }
  geometry.computeVertexNormals();
  if (trim) {
    // The opaque sea covers fully submerged faces.
    const indices = geometry.index.array, above = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (Math.max(p.getY(a), p.getY(b), p.getY(c)) >= -.05) above.push(a, b, c);
    }
    geometry.setIndex(above);
  }
  return geometry;
}
