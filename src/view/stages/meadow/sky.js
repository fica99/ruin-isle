// The sea around the island and the rocks that break its horizon.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIR, WORLD, NOISE, shared, world } from '../../light.js';
import { air } from '../../mood.js';
import { PLACES, MEADOW } from './land.js';
import { makeIsland } from '../../sky.js';

export function makeSea() {
  const geometry = new THREE.RingGeometry(1, 900, 96, 1).rotateX(-Math.PI / 2);
  // Keep the inner rim at the centre of the island.
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)), k = (r / 900) ** 1.6 * 900 / r;
    p.setXYZ(i, p.getX(i) * k, 0, p.getZ(i) * k + 20);
  }
  const sea = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { ...air, ...world, uTime: shared.uTime },
    vertexShader: 'varying vec3 vAt; void main() { vAt = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.); }',
    fragmentShader: /* glsl */`
varying vec3 vAt; uniform float uTime;
uniform vec3 uSeaDeep, uSeaShoal, uSeaClear, uSeaGlint, uSeaFoam;
${NOISE}${AIR}${WORLD}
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
  vec3 c = mix(uSeaClear, uSeaShoal, smoothstep(.0, .55, depth));
  c = mix(c, uSeaDeep, smoothstep(.3, 3.4, depth + (h - 1.2) * .25));
  c *= .72 + .42 * smoothstep(.6, 2.1, h);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  float fres = .04 + .86 * pow(1. - max(dot(n, v), 0.), 4.2);
  c = mix(c, skyColor(normalize(r)), fres);
  // Painted glitter: hard little sparks under the sun.
  float glint = pow(max(dot(r, uSun), 0.), 90.);
  float spark = step(.62, vnoise(p * 2.6 + vec2(uTime * .9, -uTime * .7)) * .6 + vnoise(p * 1.1 - uTime * .4) * .5);
  c += uSeaGlint * (glint * .55 + smoothstep(.04, .35, glint) * spark * 1.1 * fine + pow(max(dot(r, uSun), 0.), 9.) * .10);
  // Foam: a lace edge on the shore and two lines that run in.
  float shore = depth + (vnoise(p * .8 + uTime * .12) - .5) * .30;
  float lace = vnoise(p * 2.4 + vec2(uTime * .25, 0.)) * .6 + vnoise(p * 5.1 - uTime * .2) * .4;
  float run = fract(shore * 1.15 + uTime * .13 + vnoise(p * .22) * .8);
  float lines = smoothstep(.86, .93, run) * (1. - smoothstep(.97, 1., run)) * smoothstep(1.7, .2, shore);
  float foam = max(smoothstep(.22, .10, shore + lace * .14), lines * smoothstep(.30, .55, lace));
  foam = max(foam, smoothstep(1.95, 2.15, h + lace * .22) * .35 * fine);
  c = mix(c, uSeaFoam, foam * inside * .9 + foam * (1. - inside) * .5);
  gl_FragColor = vec4(air(c, vAt), 1.);
}`
  }));
  sea.position.y = 0;
  return sea;
}

const ROCK = /* glsl */`
float flat_ = smoothstep(.62, .84, n.y + (vnoise(vAt.xz * .35) - .5) * .25);
float seam = vnoise(vec2(vAt.x * .08 + vAt.z * .08, vAt.y * .9));
vec3 rock = mix(vec3(.30, .25, .27), vec3(.60, .47, .36), seam * .7 + vnoise(vAt.xz * .3) * .3);
diffuseColor.rgb = mix(rock, meadow(vAt.xz * .6) * 1.05, flat_ * smoothstep(1.5, 4., vAt.y));
`;
export async function makeFarIslands(toon, breathe, phone) {
  const group = new THREE.Group(), { temple } = PLACES;
  const rocks = [];
  const material = toon({ key: 'far', head: MEADOW, albedo: ROCK });
  const add = async (x, z, rx, rz, tall, seed, flat = .35, detail = 72) => {
    const grid = phone ? Math.round(detail * .65) : detail;
    const geometry = await makeIsland(breathe, x, z, rx, rz, tall, seed, flat, grid, phone);
    if (phone && seed !== 4) rocks.push(geometry);
    else group.add(new THREE.Mesh(geometry, material));
  };
  await add(temple.x, temple.z - 4, 58, 54, temple.y + 1.5, 4, .42, 110);
  await add(-150, -150, 60, 42, 30, 9);
  await add(120, -250, 90, 60, 46, 15);
  await add(-95, -330, 80, 50, 38, 21);
  await add(210, -60, 50, 60, 26, 33);
  await add(-230, 60, 60, 70, 34, 41);
  await add(-30, -110, 9, 8, 13, 52, .5, 40);
  await add(52, -92, 11, 9, 17, 57, .5, 40);
  await add(58, -22, 6, 7, 9, 63, .5, 40);
  await add(-62, 10, 8, 7, 12, 71, .5, 40);
  if (rocks.length) group.add(new THREE.Mesh(mergeGeometries(rocks), material));
  return group;
}
