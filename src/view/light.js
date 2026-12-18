// One sun, one sky, one air. Every material on the island is lit by the same few lines of GLSL.
import * as THREE from 'three';
import { smoothstep, noise } from '../geometry.js';
import { COURT, height, land, pathDistance, COLLIDERS } from '../levels/meadow/land.js';

export const SUN = new THREE.Vector3(-.80, .40, -.50).normalize();

export const shared = {
  uTime: { value: 0 },
  uSun: { value: SUN },
  uHero: { value: new THREE.Vector3() },
  uGlow: { value: 0 },                                  // amber light in the carvings, 0..1
  uWorld: { value: null },
  uCut: { value: null }
};

// ---------------------------------------------------------------- the island as a texture: height, grass, path, shore
export const AREA = { x0: -44, z0: -64, w: 88, d: 176 };
const STEP = .5;
export function makeWorldTexture() {
  const w = AREA.w / STEP, h = AREA.d / STEP, data = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = AREA.x0 + (i + .5) * STEP, z = AREA.z0 + (j + .5) * STEP, k = (j * w + i) * 4;
    const shore = land(x, z), path = pathDistance(x, z);
    const court = Math.hypot(x - COURT.x, z - COURT.z);
    let grass = smoothstep(.4, -1.6, shore);
    grass *= smoothstep(.85, 1.9, path + (noise(x * .9, z * .9) - .5) * .9) * .9 + .1 * smoothstep(.5, 1.1, path);
    // Between the stones of the ruin only tufts find room.
    if (z < 1.2) grass *= smoothstep(14.2, 15.4, court) * (Math.abs(x) < 5.8 && z > -12 ? 0 : 1) * (Math.abs(x) < 4.4 && z < -35 ? .12 : 1);
    else if (z < 4.4) grass *= smoothstep(3.1, 4.2, z) * (Math.abs(x) < 3.6 ? 0 : 1);
    for (const c of COLLIDERS) if (!c.box && z > 3) grass *= smoothstep(c.r * .72, c.r + .35, Math.hypot(x - c.x, z - c.z));
    data[k] = height(x, z);
    data[k + 1] = grass;
    data[k + 2] = smoothstep(1.7, .35, path) * (z > 2 ? 1 : 0);
    data[k + 3] = shore;
  }
  const texture = new THREE.DataTexture(toHalf(data), w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  shared.uWorld.value = texture;
}
function toHalf(data) {
  const out = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = THREE.DataUtils.toHalfFloat(data[i]);
  return out;
}

// ---------------------------------------------------------------- GLSL shared by everything
export const NOISE = /* glsl */`
float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.3; a *= .5; } return s; }
`;

export const AIR = /* glsl */`
uniform vec3 uSun;
// The clear sky in one direction. Warm round the sun, lilac opposite, deep teal above.
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.), s = dot(d, uSun), around = dot(normalize(d.xz + 1e-5), normalize(uSun.xz)) * .5 + .5;
  vec3 horizon = mix(vec3(.66, .50, .62), vec3(1.16, .68, .38), smoothstep(.25, 1., around));
  vec3 middle = mix(vec3(.30, .47, .70), vec3(.62, .66, .66), around * around);
  vec3 top = vec3(.085, .235, .46);
  vec3 c = mix(horizon, middle, smoothstep(.0, .20, h));
  c = mix(c, top, smoothstep(.12, .85, h));
  float m = max(s, 0.);
  return c + vec3(1., .52, .20) * (pow(m, 5.) * .16 + pow(m, 40.) * .42) + vec3(1., .74, .42) * pow(m, 320.) * .9;
}
// Air between the eye and a thing: distance turns into sky.
vec3 air(vec3 c, vec3 at) {
  vec3 way = at - cameraPosition; float far = length(way); vec3 d = way / far;
  float amount = 1. - exp(-pow(far * .0052, 1.25) * mix(1., .45, smoothstep(0., 60., at.y)));
  d.y = max(d.y, .015) * .55 + .015;
  return mix(c, skyColor(normalize(d)), min(amount, .92));
}
`;

export const PAINT = /* glsl */`
const vec3 SUNLIGHT = vec3(1.42, 1.06, .68);
const vec3 SKYLIGHT = vec3(.36, .435, .60);
const vec3 BOUNCE = vec3(.40, .33, .34);
// Two soft bands of sun, a cool sky fill that still models the form, warm light back from the ground.
vec3 paint(vec3 albedo, vec3 n, vec3 v, float shade, float ao) {
  float nl = dot(n, uSun);
  float band = smoothstep(-.02, .16, nl) * shade, top = smoothstep(.38, .70, nl) * shade;
  vec3 fill = mix(BOUNCE, SKYLIGHT, n.y * .5 + .5) * (.78 + .34 * smoothstep(-.4, .8, dot(n, normalize(vec3(.55, .35, .75)))));
  vec3 light = fill * ao + SUNLIGHT * (band * .70 + top * .30) * mix(.6, 1., ao);
  float edge = pow(1. - max(dot(n, v), 0.), 3.2) * smoothstep(-.35, .55, dot(-v, uSun) * .6 + nl * .5 + .15);
  return albedo * light + (albedo * .6 + .06) * SUNLIGHT * edge * .85 * mix(.35, 1., shade) * ao;
}
`;

// The colour of the meadow. Ground and blades ask the same function, so they melt together.
export const MEADOW = /* glsl */`
uniform sampler2D uWorld;
vec2 worldUv(vec2 p) { return (p - vec2(${AREA.x0}., ${AREA.z0}.)) / vec2(${AREA.w}., ${AREA.d}.); }
vec4 world(vec2 p) { return texture2D(uWorld, worldUv(p)); }
vec3 meadow(vec2 p) {
  float a = vnoise(p * .055 + 3.), b = vnoise(p * .17 - 8.), c = vnoise(p * .62);
  vec3 col = mix(vec3(.130, .235, .050), vec3(.250, .330, .055), smoothstep(.25, .75, a));
  col = mix(col, vec3(.065, .185, .085), smoothstep(.52, .86, b) * .75);
  col = mix(col, vec3(.46, .38, .085), smoothstep(.60, .92, a * .6 + b * .25 + c * .25) * .7);
  return col;
}
// Slow fronts of wind that roll over the field, 0..1.
float gust(vec2 p, float t) {
  vec2 w = vec2(.86, .51);
  vec2 q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
  float n = vnoise(vec2(q.x * .085 - t * .55, q.y * .032 + t * .03));
  float m = vnoise(vec2(q.x * .24 - t * 1.05, q.y * .11));
  return smoothstep(.30, .86, n * .72 + m * .34);
}
`;

// ---------------------------------------------------------------- toon material, built on Lambert so skins, maps and shadows just work
const LIT_VERTEX = /* glsl */`
#include <worldpos_vertex>
#if !defined( USE_SHADOWMAP ) && !defined( USE_ENVMAP ) && !defined( DISTANCE ) && !defined( USE_TRANSMISSION )
  vec4 worldPosition = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    worldPosition = instanceMatrix * worldPosition;
  #endif
  worldPosition = modelMatrix * worldPosition;
#endif
vAt = worldPosition.xyz;
`;

/**
 * options: vertex (extra code after begin_vertex), head (declarations for both), albedo (code that may change `diffuseColor.rgb`, `n`, `ao`),
 * after (code that may change `outgoingLight`), uniforms, flash (give every mesh its own flash uniform).
 */
export function toon({ color = 0xffffff, map = null, vertexColors = false, side = THREE.FrontSide, transparent = false, head = '', vertexHead = '', vertex = '', albedo = '', after = '', uniforms = {}, key = '' } = {}) {
  const material = new THREE.MeshLambertMaterial({ color, map, vertexColors: false, side, transparent });
  if (vertexColors) material.defines = { STONE: 1 };
  const own = { uFlash: { value: 0 }, uFade: { value: 1 }, ...uniforms };
  material.userData.uniforms = own;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, own, { uSun: shared.uSun, uTime: shared.uTime, uWorld: shared.uWorld, uGlow: shared.uGlow });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vAt;
#ifdef STONE
attribute vec4 color; varying vec4 vStone;
#endif
uniform float uTime;
${NOISE}${head}${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef STONE
vStone = color;
#endif
${vertex}`)
      .replace('#include <worldpos_vertex>', LIT_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vAt;
#ifdef STONE
varying vec4 vStone;
#endif
uniform float uTime; uniform float uGlow; uniform float uFlash; uniform float uFade;
${NOISE}${AIR}${PAINT}${MEADOW}${head}`)
      .replace('#include <bumpmap_pars_fragment>', '#include <shadowmask_pars_fragment>\n#include <bumpmap_pars_fragment>')
      .replace('#include <lights_lambert_fragment>', '')
      .replace('#include <lights_fragment_begin>', '')
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace('#include <aomap_fragment>', `
if (uFade < 1. && hash1(floor(gl_FragCoord.xy)) > uFade) discard;
vec3 n = normalize((vec4(normal, 0.) * viewMatrix).xyz), v = normalize(cameraPosition - vAt);
float ao = 1.; vec3 glow = vec3(0.);
#ifdef STONE
ao = mix(.30, 1., vStone.r);
#endif
${albedo}`)
      .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', `
vec3 outgoingLight = paint(diffuseColor.rgb, n, v, getShadowMask(), ao) + glow;
${after}
outgoingLight = mix(outgoingLight, vec3(1.6, 1.45, 1.2), uFlash);
outgoingLight = air(outgoingLight, vAt);`)
      .replace('#include <envmap_fragment>', '');
  };
  material.customProgramCacheKey = () => [key, head, vertexHead, vertex, albedo, after].join('|');
  return material;
}

/** Old pale stone with moss on what faces up, its joints dark, its carvings able to glow. */
export const STONE = /* glsl */`
vec3 p3 = vAt * .9;
float grain = vnoise(p3.xz * 2.6 + p3.y * 1.7) * .5 + vnoise(p3.xy * 5.1 + p3.z * 2.3) * .3 + vnoise(p3.zy * 11. + p3.x) * .2;
vec3 warm = vec3(.60, .51, .42), cold = vec3(.42, .415, .42);
diffuseColor.rgb = mix(cold, warm, smoothstep(.15, .85, vStone.g * .75 + grain * .35)) * (.80 + .34 * grain) * uTint;
// Worn edges catch light: where the surface turns quickly the stone is paler, as a painter would touch it.
float curve = length(fwidth(n)) / max(length(fwidth(vAt)), 1e-4);
diffuseColor.rgb *= 1. + .42 * smoothstep(1.6, 6.5, curve) * smoothstep(.2, .8, grain + .2) * smoothstep(60., 22., length(cameraPosition - vAt));
float damp = fbm(vAt.xz * .55 + vAt.y * .35) + (grain - .5) * .30 + (vnoise(vAt.xz * 9.) - .5) * .14;
float moss = smoothstep(.42, .66, n.y + (damp - .5) * 1.5 - .12) * smoothstep(.47, .56, damp + (1. - vStone.r) * .34 - (1. - min(uMoss, 1.)) * .13) * min(1., .7 + uMoss * .3) * step(.01, uMoss);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.11, .20, .055), vec3(.26, .32, .07), grain), moss);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.80, .52, .26) * .7, vStone.b * .45);
float lit = vStone.b * uCarve;
glow = mix(vec3(1.25, .50, .10), vec3(1.9, 1.02, .34), lit) * lit * (1.05 + .15 * sin(uTime * 2.1 + vAt.x + vAt.y));
`;
export function stone({ tint = 0xffffff, moss = 1, carve = { value: 0 }, ...rest } = {}) {
  return toon({
    vertexColors: true, key: 'stone', ...rest, albedo: STONE + (rest.albedo || ''),
    head: 'uniform vec3 uTint; uniform float uMoss; uniform float uCarve;\n' + (rest.head || ''),
    uniforms: { uTint: { value: new THREE.Color(tint) }, uMoss: { value: moss }, uCarve: carve, ...rest.uniforms }
  });
}
