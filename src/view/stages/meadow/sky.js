// Painted clouds (drawn once into a texture), the sea with foam, and the far islands.
import * as THREE from 'three';
import { AIR, MEADOW, NOISE, shared, SUN, toon } from '../../light.js';
import { fbm, smoothstep } from '../../../geometry.js';
import { PLACES } from '../../../levels/meadow/land.js';

const CLOUDS = /* glsl */`
varying vec2 vUv;
${NOISE}
uniform vec2 uSunAt;
float puffs(vec2 p) {                       // rounded cells, the shape of a cumulus head
  vec2 i = floor(p), f = fract(p); float d = 1.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), o = hash2(i + g) * .8 + .1;
    d = min(d, length(g + o - f));
  }
  return 1. - d;
}
float billow(vec2 p) { return puffs(p) * .52 + puffs(p * 2.1 + 5.) * .27 + puffs(p * 4.3 + 9.) * .14 + puffs(p * 8.7) * .07; }
// One bank of cloud: x runs round the horizon, y is elevation. Flat base, heaped top.
float bank(vec2 p, float base, float tall, float scale, float seed, float cover) {
  float hump = vnoise(vec2(p.x * scale * .38 + seed, seed)) * .65 + vnoise(vec2(p.x * scale * 1.1 + seed, seed + 4.)) * .35;
  float top = base + tall * smoothstep(1. - cover, 1.05, hump + .12 + (puffs(vec2(p.x * scale * .8 + seed, seed)) - .6) * .35);
  float y = (p.y - base) / max(top - base, .001);
  float round_ = 1. - y * y;
  float d = round_ * .62 + .30 * smoothstep(.75, .25, y) * smoothstep(.30, .65, (top - base) / tall) + (billow(vec2(p.x * scale, p.y * scale * 1.15) + seed) - .56) * .95;
  return (d - .7 * smoothstep(.50, .12, (top - base) / tall)) * smoothstep(-.10, .12, y) * step(base + .004, top);
}
vec4 layer(vec2 p, float base, float tall, float scale, float seed, float cover, vec3 litC, vec3 midC, vec3 darkC) {
  float d = bank(p, base, tall, scale, seed, cover);
  float a = smoothstep(.20, .30, d);
  if (a <= 0.) return vec4(0.);
  vec2 to = normalize(uSunAt - p + vec2(0., .12));
  float near = bank(p + to * .05 * 8. / scale, base, tall, scale, seed, cover), far = bank(p + to * .12 * 8. / scale, base, tall, scale, seed, cover);
  float light = smoothstep(-.18, .34, (d - near) * 1.1 + (d - far) * .6 + .06);
  float rise = smoothstep(base, base + tall, p.y);
  vec3 c = mix(darkC, midC, smoothstep(.12, .55, light + rise * .25));
  c = mix(c, litC, smoothstep(.50, .82, light + rise * .12));
  c += litC * .5 * (1. - smoothstep(.22, .40, d)) * exp(-length((uSunAt - p) * vec2(.8, 1.)) * 1.6);   // bright hem near the sun
  return vec4(c, a);
}
void main() {
  vec2 p = vec2((vUv.x - .5) * 6.28318, vUv.y * 1.5708);
  float sunny = exp(-length((uSunAt - p) * vec2(.55, .9)) * .9);
  vec3 hot = mix(vec3(1.05, .86, .74), vec3(1.7, 1.18, .72), sunny), mid = mix(vec3(.74, .62, .70), vec3(1.12, .74, .56), sunny), dark = mix(vec3(.44, .43, .60), vec3(.68, .47, .50), sunny);
  vec4 sum = vec4(0.);
  // High feathers first, then three heaps, nearest last.
  float wisps = smoothstep(.50, .85, fbm(vec2(p.x * 2.1 + p.y * 1.6, p.y * 9. - p.x * .8) + vec2(0., fbm(p * 3.) * 1.6))) * smoothstep(.30, .55, p.y) * (1. - smoothstep(.95, 1.3, p.y));
  sum = vec4(mix(mid, hot, .75), wisps * .50);
  vec4 l = layer(p, .085, .20, 5.5, 3.1, .62, mix(hot, mid, .35), mix(mid, dark, .2), mix(dark, mid, .35)); sum = mix(sum, vec4(l.rgb, 1.), l.a * .85);
  l = layer(p, .035, .34, 3.6, 11.7, .50, hot, mid, dark); sum = mix(sum, vec4(l.rgb, 1.), l.a * .95);
  l = layer(p, .42, .17, 4.2, 27.3, .42, hot * 1.04, mid, dark); sum = mix(sum, vec4(l.rgb, 1.), l.a * .95);
  gl_FragColor = sum;
}`;

function paintClouds(renderer) {
  const target = new THREE.WebGLRenderTarget(4096, 1024, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
  const sunAt = new THREE.Vector2(Math.atan2(SUN.x, -SUN.z), Math.asin(SUN.y));
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uSunAt: { value: sunAt } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: CLOUDS, depthTest: false
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(before);
  quad.material.dispose();
  quad.geometry.dispose();
  return target.texture;
}

export function makeSky(renderer) {
  const group = new THREE.Group();
  const clouds = paintClouds(renderer);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uSun: shared.uSun, uClouds: { value: clouds }, uTime: shared.uTime },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
varying vec3 vDir; uniform sampler2D uClouds; uniform float uTime;
${AIR}
void main() {
  vec3 d = normalize(vDir), c = skyColor(d);
  float s = dot(d, uSun);
  c += vec3(3.2, 2.3, 1.3) * smoothstep(.99935, .99965, s);
  if (d.y > 0.) {
    vec2 uv = vec2(atan(d.x, -d.z) / 6.28318 + .5 - uTime * .00012, asin(d.y) / 1.5708);
    vec4 k = texture2D(uClouds, uv, -1.);
    c = mix(c, mix(k.rgb, c, .12 + .35 * (1. - smoothstep(0., .16, d.y))), k.a * smoothstep(0., .035, d.y));
  }
  gl_FragColor = vec4(c, 1.);
}`
  }));
  dome.frustumCulled = false;
  dome.renderOrder = 5;                                   // after the solid world, so most of it is never drawn
  group.add(dome, makeSea(), makeFarIslands());
  return group;
}

function makeSea() {
  const geometry = new THREE.RingGeometry(1, 900, 96, 40).rotateX(-Math.PI / 2);
  // Rings closer together near the island.
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)), k = (r / 900) ** 1.6 * 900 / r;
    p.setXYZ(i, p.getX(i) * k, 0, p.getZ(i) * k + 20);
  }
  const sea = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { uSun: shared.uSun, uTime: shared.uTime, uWorld: shared.uWorld },
    vertexShader: 'varying vec3 vAt; void main() { vAt = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.); }',
    fragmentShader: /* glsl */`
varying vec3 vAt; uniform float uTime;
${NOISE}${AIR}${MEADOW}
float swell(vec2 p) {
  float t = uTime;
  return vnoise(p * .09 + vec2(t * .10, t * .05)) * 1.6 + vnoise(p * .31 - vec2(t * .22, -t * .13)) * .75 + vnoise(p * .95 + vec2(-t * .35, t * .30)) * .30;
}
void main() {
  vec2 p = vAt.xz; vec3 v = cameraPosition - vAt; float far = length(v); v /= far;
  float fine = 1. / (1. + far * .018), e = .22 + far * .012;
  float h = swell(p);
  vec3 n = normalize(vec3((h - swell(p + vec2(e, 0.))) / e * .42 * fine, 1., (h - swell(p + vec2(0., e))) / e * .42 * fine));
  vec2 uv = worldUv(p);
  float inside = step(abs(uv.x - .5), .497) * step(abs(uv.y - .5), .497);
  vec4 w = mix(vec4(-5., 0., 0., 30.), texture2D(uWorld, uv), inside);
  float depth = max(-w.r, 0.);
  vec3 deep = vec3(.020, .115, .185), shoal = vec3(.10, .46, .42), clear = vec3(.42, .62, .46);
  vec3 c = mix(clear, shoal, smoothstep(.0, .55, depth));
  c = mix(c, deep, smoothstep(.3, 3.4, depth + (h - 1.2) * .25));
  c *= .72 + .42 * smoothstep(.6, 2.1, h);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  float fres = .04 + .86 * pow(1. - max(dot(n, v), 0.), 4.2);
  c = mix(c, skyColor(normalize(r)), fres);
  // Painted glitter: hard little sparks under the sun.
  float glint = pow(max(dot(r, uSun), 0.), 90.);
  float spark = step(.62, vnoise(p * 2.6 + vec2(uTime * .9, -uTime * .7)) * .6 + vnoise(p * 1.1 - uTime * .4) * .5);
  c += vec3(1.9, 1.25, .62) * (glint * .55 + smoothstep(.04, .35, glint) * spark * 1.1 * fine + pow(max(dot(r, uSun), 0.), 9.) * .10);
  // Foam: a lace edge on the shore and two lines that run in.
  float shore = depth + (vnoise(p * .8 + uTime * .12) - .5) * .30;
  float lace = vnoise(p * 2.4 + vec2(uTime * .25, 0.)) * .6 + vnoise(p * 5.1 - uTime * .2) * .4;
  float run = fract(shore * 1.15 + uTime * .13 + vnoise(p * .22) * .8);
  float lines = smoothstep(.86, .93, run) * (1. - smoothstep(.97, 1., run)) * smoothstep(1.7, .2, shore);
  float foam = max(smoothstep(.22, .10, shore + lace * .14), lines * smoothstep(.30, .55, lace));
  foam = max(foam, smoothstep(1.95, 2.15, h + lace * .22) * .35 * fine);
  c = mix(c, vec3(1.12, .96, .84), foam * inside * .9 + foam * (1. - inside) * .5);
  gl_FragColor = vec4(air(c, vAt), 1.);
}`
  }));
  sea.position.y = 0;
  return sea;
}

// Rock islands round the horizon and the hill that carries the temple. Height is a function, so every one has its own outline.
function island(cx, cz, rx, rz, tall, seed, flat = .35, detail = 72) {
  const geometry = new THREE.PlaneGeometry(2.5, 2.5, detail, detail).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const r = Math.hypot(x, z) + (fbm(x * 2.2 + seed, z * 2.2) - .5) * .55;
    const body = smoothstep(1, flat, r);
    const steps = body * 4 + fbm(x * 5 + seed, z * 5) * .8, terrace = (Math.floor(steps) + smoothstep(.25, .8, steps % 1)) / 4.6;
    const y = (body * .45 + terrace * .55) * tall + (fbm(x * 9 + seed, z * 9) - .5) * tall * .10 * body - (1 - body) * 4;
    p.setXYZ(i, cx + x * rx, y, cz + z * rz);
  }
  geometry.computeVertexNormals();
  return geometry;
}
const ROCK = /* glsl */`
float flat_ = smoothstep(.62, .84, n.y + (vnoise(vAt.xz * .35) - .5) * .25);
float seam = vnoise(vec2(vAt.x * .08 + vAt.z * .08, vAt.y * .9));
vec3 rock = mix(vec3(.30, .25, .27), vec3(.60, .47, .36), seam * .7 + vnoise(vAt.xz * .3) * .3);
diffuseColor.rgb = mix(rock, meadow(vAt.xz * .6) * 1.05, flat_ * smoothstep(1.5, 4., vAt.y));
`;
function makeFarIslands() {
  const group = new THREE.Group(), { temple } = PLACES;
  const material = toon({ key: 'far', albedo: ROCK });
  const add = (...args) => {
    const mesh = new THREE.Mesh(island(...args), material);
    group.add(mesh);
  };
  add(temple.x, temple.z - 4, 58, 54, temple.y + 1.5, 4, .42, 110);
  add(-150, -150, 60, 42, 30, 9);
  add(120, -250, 90, 60, 46, 15);
  add(-95, -330, 80, 50, 38, 21);
  add(210, -60, 50, 60, 26, 33);
  add(-230, 60, 60, 70, 34, 41);
  add(-30, -110, 9, 8, 13, 52, .5, 40);
  add(52, -92, 11, 9, 17, 57, .5, 40);
  add(58, -22, 6, 7, 9, 63, .5, 40);
  add(-62, 10, 8, 7, 12, 71, .5, 40);
  return group;
}
