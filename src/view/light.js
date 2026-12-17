// One sun, one sky, one air. Every material of a place is lit by the same few lines; the mood fills in the colours.
import * as THREE from 'three';
import { air } from './mood.js';

export const defaultWorld = new THREE.DataTexture(new Uint8Array(4), 1, 1);
defaultWorld.needsUpdate = true;
export const world = {
  uWorld: { value: defaultWorld },
  uArea: { value: new THREE.Vector4(0, 0, 1, 1) }
};
export const shared = {
  ...air, ...world,
  uTime: { value: 0 },
  uFire: { value: new THREE.Vector4() }
};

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
uniform vec3 uSun, uHorizonAway, uHorizonSun, uMiddleAway, uMiddleSun, uSkyTop, uHaloColor, uAureoleColor, uStormColor;
uniform vec3 uHorizonCurve; uniform vec4 uSkyHeights, uHalo, uAureole, uAirDensity, uAirHeight, uAirRay;
uniform float uStorm;
// The clear sky in one direction. Warm round the sun, lilac opposite, deep teal above.
vec3 skyColor(vec3 d) {
  vec2 sun = uSun.xz / max(length(uSun.xz), 1e-5);
  float h = max(d.y, 0.), s = dot(d, uSun), around = dot(normalize(d.xz + 1e-5), sun) * .5 + .5;
  vec3 horizon = mix(uHorizonAway, uHorizonSun, smoothstep(uHorizonCurve.x, uHorizonCurve.y, around));
  vec3 middle = mix(uMiddleAway, uMiddleSun, pow(max(around, 0.), uHorizonCurve.z));
  vec3 top = uSkyTop;
  vec3 c = mix(horizon, middle, smoothstep(uSkyHeights.x, uSkyHeights.y, h));
  c = mix(c, top, smoothstep(uSkyHeights.z, uSkyHeights.w, h));
  float m = max(s, 0.);
  return c + uHaloColor * (pow(m, uHalo.x) * uHalo.y + pow(m, uHalo.z) * uHalo.w) + uAureoleColor * pow(m, uAureole.x) * uAureole.y + uStormColor * uStorm;
}
// Air between the eye and a thing: distance turns into sky.
vec3 air(vec3 c, vec3 at) {
  vec3 way = at - cameraPosition; float far = length(way); vec3 d = way / far;
  float amount = 1. - exp(-pow(far * uAirDensity.x, uAirDensity.y) * mix(uAirDensity.w, uAirHeight.x, smoothstep(uAirHeight.y, uAirHeight.z, at.y)));
  d.y = max(d.y, uAirRay.x) * uAirRay.y + uAirRay.z;
  return mix(c, skyColor(normalize(d)), min(amount, uAirDensity.z));
}
`;

export const PAINT = /* glsl */`
uniform vec3 uSunlight, uSkylight, uBounce, uSide;
uniform vec4 uSunBands, uFillBand, uRim, uRimShade;
uniform vec3 uSunMix;
uniform vec4 uFire;
// Two soft bands of sun, a cool sky fill that still models the form, warm light back from the ground.
vec3 paint(vec3 albedo, vec3 n, vec3 v, float shade, float ao) {
  float nl = dot(n, uSun);
  float band = smoothstep(uSunBands.x, uSunBands.y, nl) * shade, top = smoothstep(uSunBands.z, uSunBands.w, nl) * shade;
  vec3 fill = mix(uBounce, uSkylight, n.y * .5 + .5) * (uFillBand.x + uFillBand.y * smoothstep(uFillBand.z, uFillBand.w, dot(n, uSide)));
  vec3 light = fill * ao + uSunlight * (band * uSunMix.x + top * uSunMix.y) * mix(uSunMix.z, 1., ao);
  float edge = pow(1. - max(dot(n, v), 0.), uRim.x) * smoothstep(uRim.y, uRim.z, dot(-v, uSun) * uRim.w + nl * uRimShade.x + uRimShade.y);
  return albedo * light + (albedo * .6 + .06) * uSunlight * edge * uRimShade.z * mix(uRimShade.w, 1., shade) * ao;
}
`;

export const WORLD = /* glsl */`
uniform sampler2D uWorld; uniform vec4 uArea;
vec2 worldUv(vec2 p) { return (p - uArea.xy) / uArea.zw; }
vec4 world(vec2 p) { return texture2D(uWorld, worldUv(p)); }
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
 * after (code that may change `outgoingLight`), uniforms, fade (the material can turn to dust through uFade; only such a one discards).
 */
export function toon({ color = 0xffffff, map = null, vertexColors = false, side = THREE.FrontSide, transparent = false, fade = false, head = '', vertexHead = '', vertex = '', albedo = '', after = '', uniforms = {}, key = '' } = {}) {
  const material = new THREE.MeshLambertMaterial({ color, map, vertexColors: false, side, transparent });
  if (vertexColors) material.defines = { STONE: 1 };
  const own = { uFlash: { value: 0 }, ...(fade ? { uFade: { value: 1 } } : {}), ...uniforms };
  material.userData.uniforms = own;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vAt;
#ifdef STONE
attribute vec4 color; varying vec4 vStone;
#endif
uniform float uTime;
${NOISE}${WORLD}${head}${vertexHead}`)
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
uniform float uTime; uniform float uFlash; ${fade ? 'uniform float uFade;' : ''}
${NOISE}${AIR}${PAINT}${WORLD}${head}`)
      .replace('#include <bumpmap_pars_fragment>', '#include <shadowmask_pars_fragment>\n#include <bumpmap_pars_fragment>')
      .replace('#include <lights_lambert_fragment>', '')
      .replace('#include <lights_fragment_begin>', '')
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace('#include <aomap_fragment>', `
${fade ? 'if (uFade < 1. && hash1(floor(gl_FragCoord.xy)) > uFade) discard;' : ''}
vec3 n = normalize((vec4(normal, 0.) * viewMatrix).xyz), v = normalize(cameraPosition - vAt);
float ao = 1.; vec3 glow = vec3(0.);
#ifdef STONE
ao = mix(.30, 1., vStone.r);
#endif
${albedo}`)
      .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', `
vec3 outgoingLight = paint(diffuseColor.rgb, n, v, getShadowMask(), ao) + glow;
${after}
if (uFire.w > 0.) {
  vec3 toFire = uFire.xyz - vAt;
  float d = length(toFire), falloff = max(0., 1. - d / 7.);
  float wrap = clamp((dot(n, toFire / max(d, .001)) + .35) / 1.35, 0., 1.);
  outgoingLight += (diffuseColor.rgb + .08) * vec3(2.4, .85, .22) * (falloff * falloff * wrap * uFire.w);
}
outgoingLight += diffuseColor.rgb * uStormColor * (uStorm * (.30 + .70 * max(n.y, 0.)));
outgoingLight = mix(outgoingLight, vec3(1.6, 1.45, 1.2), uFlash);
outgoingLight = air(outgoingLight, vAt);`)
      .replace('#include <envmap_fragment>', '');
  };
  material.customProgramCacheKey = () => [key, fade, head, vertexHead, vertex, albedo, after].join('|');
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
