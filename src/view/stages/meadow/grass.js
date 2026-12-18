// The ground and everything that grows on it. Blades are real geometry, batched by shape.
import * as THREE from 'three';
import { AIR, WORLD, NOISE, shared, world, toon } from '../../light.js';
import { air } from '../../mood.js';
import { AREA, STEP, GUST, MEADOW, COLLIDERS, height, land, walk } from './land.js';
import { clamp, smoothstep } from '../../../geometry.js';

const CHUNK = 8, MOST = 13000;                              // blades in one square right under your feet
const BLOCK = 32, TABLE_W = 1024;
const CUT = 4;                                            // cut marks per metre
const NEAR = 10, FAR = 26, MIN_DETAIL = .65;
const keepAt = d => (1 - .94 * smoothstep(5, 46, d)) * (1 - .5 * smoothstep(46, 90, d));
const squareDistance = (eye, x, z, half) => Math.hypot(Math.max(0, Math.abs(eye.x - x) - half), Math.max(0, Math.abs(eye.z - z) - half));
/** Every kind of plant has its own luck: a change of the coast does not move the trees. */
export function makeRandom(seed) {
  return () => { seed = Math.imul(seed ^ seed >>> 15, seed | 1) + 0x6d2b79f5 | 0; return ((seed ^ seed >>> 14) >>> 0) / 4294967296; };
}

export async function makeGround(heights, uCut, breathe, phone) {
  const step = STEP, nx = AREA.w / step, nz = AREA.d / step;
  const positions = [], index = [], row = nx + 1, tile = 22 / step;
  const columns = Array.from({ length: nx / tile }, () => Array.from({ length: nz / tile }, () => []));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = AREA.x0 + i * step, z = AREA.z0 + j * step;
    positions.push(x, heights[j * row + i], z);
  }
  for (let j = 0; j < nz; j++) {
    await breathe();
    for (let i = 0; i < nx; i++) {
      const a = j * row + i;
      if (Math.max(positions[a * 3 + 1], positions[(a + row + 1) * 3 + 1]) < -2.6) continue;    // deep sea floor is never seen
      const part = columns[Math.floor(i / tile)][Math.floor(j / tile)];
      // Keep the original normals where the opaque sea meets the shore.
      if (!phone || Math.max(heights[a], heights[a + row], heights[a + 1], heights[a + row + 1]) >= -.05) {
        part.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = toon({
    key: 'ground', head: 'uniform sampler2D uCut;\n' + MEADOW, uniforms: { uCut },
    albedo: /* glsl */`
vec4 w = world(vAt.xz);
float far = length(cameraPosition - vAt), g1 = vnoise(vAt.xz * 1.9), g2 = vnoise(vAt.xz * 7.3), g3 = vnoise(vAt.xz * 23.);
vec3 grass = meadow(vAt.xz);
vec3 soil = mix(vec3(.25, .16, .10), vec3(.50, .36, .21), g1 * .45 + g2 * .35 + g3 * .2);
// Old flat stones sunk into the path: some cells of a net carry one, each with its own tone and a dark rim.
vec2 net = vAt.xz * 1.35 + (vec2(g2, vnoise(vAt.xz * 7.3 + 40.)) - .5) * .20, cell = floor(net); float lie = 9., second = 9.; vec2 who = cell;
for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = cell + vec2(i, j), q = o + hash2(o) * .8 + .1 - net; float d = length(q); if (d < lie) { second = lie; lie = d; who = o; } else second = min(second, d); }
float own = hash1(who + 7.), brim = second - lie, slab = smoothstep(.10, .17, brim) * step(.50, own) * smoothstep(.25, .75, w.b + (own - .5) * .5);
soil *= 1. - .30 * smoothstep(.02, .12, brim) * (1. - smoothstep(.12, .20, brim)) * step(.50, own);
soil = mix(soil, mix(vec3(.43, .37, .33), vec3(.60, .52, .42), fract(own * 7.)) * (.86 + .26 * g3) * (.9 + .16 * smoothstep(.17, .34, brim)), slab * .85);
vec3 sand = mix(vec3(.72, .56, .36), vec3(.86, .70, .48), g1 * .5 + g3 * .5);
float seam = vnoise(vec2((vAt.x + vAt.z) * .35, vAt.y * 2.1)) * .65 + g1 * .35;
vec3 rock = mix(vec3(.27, .23, .25), vec3(.62, .49, .38), smoothstep(.2, .8, seam));
// Under dense blades the ground is their shadow; far away, where blades thin out, it takes their colour.
float cover = smoothstep(.15, .75, w.g + (g2 - .5) * .3);
float trimmed = texture2D(uCut, worldUv(vAt.xz)).r;
vec3 bed = mix(grass * mix(.42, .95, trimmed), grass * 1.18, smoothstep(14., 62., far));
vec3 c = mix(soil, bed, cover);
float steep = smoothstep(.80, .62, n.y + (g1 - .5) * .12);
c = mix(c, sand, smoothstep(1.25, .85, vAt.y + (g1 - .5) * .5) * smoothstep(-1.5, .3, w.a));
c = mix(c, rock, steep);
c *= mix(.55, 1., smoothstep(-.1, .28, vAt.y));              // wet rim
diffuseColor.rgb = c;
ao = mix(1., .78, cover * (1. - trimmed) * (1. - smoothstep(10., 40., far)));
`
  });
  const group = new THREE.Group(), point = new THREE.Vector3(), strips = [];
  // The full grid supplies seamless normals; each strip draws only its visible span.
  for (const column of columns) {
    const part = new THREE.BufferGeometry(), indices = [], tiles = [], stripBounds = new THREE.Box3();
    for (const cells of column) {
      if (!cells.length) continue;
      const bounds = new THREE.Box3();
      for (const i of cells) bounds.expandByPoint(point.fromBufferAttribute(geometry.attributes.position, i));
      stripBounds.union(bounds);
      tiles.push({ bounds, start: indices.length });
      indices.push(...cells);
      tiles.at(-1).end = indices.length;
      await breathe();
    }
    part.setAttribute('position', geometry.attributes.position);
    part.setAttribute('normal', geometry.attributes.normal);
    part.setIndex(indices);
    part.boundingSphere = stripBounds.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(part, material);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    strips.push({ mesh, tiles });
  }
  return {
    group,
    update(frustum) {
      for (const { mesh, tiles } of strips) {
        let lo = 0, hi = tiles.length - 1;
        while (hi >= lo && !frustum.intersectsBox(tiles[lo].bounds)) lo++;
        while (hi > lo && !frustum.intersectsBox(tiles[hi].bounds)) hi--;
        mesh.visible = hi >= lo;
        if (mesh.visible) mesh.geometry.setDrawRange(tiles[lo].start, tiles[hi].end - tiles[lo].start);
      }
    }
  };
}

// ---------------------------------------------------------------- blades
async function bladeSeeds(random, breathe) {
  const blades = new Uint16Array(MOST * 8), short = v => Math.round(v * 65535);
  // Blades stand in loose tufts; the order is random, so any first part of the list is an even, thinner field.
  const tufts = Array.from({ length: 620 }, () => [random() * CHUNK, random() * CHUNK, random() * 6.283, .7 + random() * .6]);
  for (let i = 0; i < MOST; i++) {
    if (i % 256 === 0) await breathe();
    const t = tufts[Math.floor(random() * tufts.length)], loose = random() < .42;
    const a = random() * 6.283, r = Math.sqrt(random()) * .34;
    const x = loose ? random() * CHUNK : (t[0] + Math.cos(a) * r + CHUNK) % CHUNK;
    const z = loose ? random() * CHUNK : (t[1] + Math.sin(a) * r + CHUNK) % CHUNK;
    const turn = loose ? random() * 6.283 : a + (random() - .5) * 1.4;
    const tall = (loose ? .62 : t[3] * (1.08 - r)) * (.78 + random() * .44);
    blades.set([short(x / CHUNK), short(z / CHUNK), short((turn + 1) / 8), short(tall / 2), short(random())], i * 8);
  }
  return blades;
}

function table(data, format, stride) {
  const rows = Math.ceil(data.length / (TABLE_W * stride));
  const pixels = new Uint16Array(TABLE_W * rows * stride);
  pixels.set(data);
  const texture = new THREE.DataTexture(pixels, TABLE_W, rows, format, THREE.UnsignedShortType);
  texture.needsUpdate = true;
  return texture;
}

function bladeBatch(rows, capacity, block, material) {
  const geometry = new THREE.InstancedBufferGeometry();
  const positions = [], indices = [], side = [];
  for (const t of rows) side.push(-1, t, 1, t);
  side.push(0, 100);
  const corners = side.length / 2;
  for (let i = 0; i < block; i++) {
    positions.push(...side);
    for (let k = 0; k < corners - 2; k++) {
      const v = i * corners + k;
      indices.push(v + k % 2, v + 1 - k % 2, v + 2);
    }
  }
  geometry.setAttribute('position', new THREE.Int8BufferAttribute(positions, 2));
  geometry.setIndex(indices);
  const instances = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 8), 8).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aPatch', new THREE.InterleavedBufferAttribute(instances, 4, 0));
  geometry.setAttribute('aSpan', new THREE.InterleavedBufferAttribute(instances, 4, 4));
  geometry.instanceCount = 0;
  // Sorting needs world bounds because the vertex buffer only holds blade corners.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, AREA.z0 + AREA.d / 2), Math.hypot(AREA.w / 2, AREA.d / 2) + 4);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { geometry, mesh, instances, count: 0 };
}

function bladeCount(list, first, end, limit) {
  let lo = first, hi = end;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid] < limit) lo = mid + 1;
    else hi = mid;
  }
  return lo - first;
}

const BLADE_VERTEX = /* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 aPatch, aSpan;
uniform highp usampler2D uSeeds, uBlades;
ivec2 bladeUv(int i) { return ivec2(i % ${TABLE_W}, i / ${TABLE_W}); }
uniform float uTime; uniform float uDensity; uniform vec4 uPush[6]; uniform sampler2D uCut; uniform vec4 uSwipe; uniform float uPixel;
uniform sampler2D uTone;
varying vec3 vColor; varying vec3 vAt; varying vec3 vNormalW; varying float vT; varying float vShine; varying float vDeep;
uniform vec3 uSun;
${NOISE}${WORLD}${GUST}
void main() {
  int blade = gl_VertexID / max(1, int(aSpan.w));
  if (blade >= int(aSpan.y)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  int seed = int(texelFetch(uBlades, bladeUv(int(aSpan.x) + blade), 0).r);
  vec4 aAt = vec4(texelFetch(uSeeds, bladeUv(seed * 2), 0)) / 65535.;
  vec2 aMore = vec2(float(seed), float(texelFetch(uSeeds, bladeUv(seed * 2 + 1), 0).r)) / 65535.;
  vec2 local = aAt.xy * 8. - 4.;
  local = aPatch.z * local.x * vec2(1., 0.) + aPatch.w * local.x * vec2(0., 1.) + aPatch.z * local.y * vec2(0., 1.) - aPatch.w * local.y * vec2(1., 0.);
  vec2 root = aPatch.xy + local;
  vec4 w = world(root);
  vec2 uv = worldUv(root);
  float far = length(root - cameraPosition.xz);
  // Fewer, wider blades with distance: each one shrinks away smoothly, nothing pops.
  float keep = uDensity * mix(1., .060, smoothstep(5., 46., far)) * mix(1., .5, smoothstep(46., 90., far));
  float alive = (1. - smoothstep(keep * .82, keep, aMore.x * (65535. / ${MOST}.))) * step(aMore.y * .85 + .04, w.g);
  if (alive < .004) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float trimmed = texture2D(uCut, uv).r;
  vec4 tone = texture2D(uTone, uv);
  float tall = aAt.w * 2. * (.62 + .62 * tone.a) * mix(.45, 1., smoothstep(.15, 1., w.g)) * alive;
  tall *= mix(1., .16 + aMore.y * .10, trimmed);
  float wide = .0215 * (1. + far * .085) * (.75 + .6 * aMore.y) * alive;
  wide = max(wide, far * uPixel * .62 * alive);
  // Fold extra rows onto their neighbours before switching index ranges.
  float row = position.y, t = row * .01, side = position.x;
  if (row == 36.) t = mix(.36, 0., aSpan.z);
  if (row == 70.) t = mix(.70, .55, aSpan.z);
  if (row == 55.) { t = mix(.55, 1., aSpan.z); side *= 1. - aSpan.z; }
  // Turn the flat side a little towards the eye so that a blade is never a line.
  float turn = aAt.z * 8. - 1.;
  vec2 face = vec2(cos(turn), sin(turn)), eye = normalize(cameraPosition.xz - root);
  vec2 across = vec2(-face.y, face.x);
  across = normalize(mix(across, vec2(-eye.y, eye.x) * (dot(across, vec2(-eye.y, eye.x)) < 0. ? -1. : 1.), .62));
  // Lean: own droop, wind fronts, flutter, and whoever walks through.
  float blow = gust(root, uTime), flutter = sin(uTime * (3.1 + aMore.y * 2.) + aMore.y * 40. + root.x * .7);
  vec2 lean = face * (.20 + .42 * aMore.y * aMore.y) + vec2(.86, .51) * (.05 + blow * .82 + flutter * (.05 + .10 * blow));
  float stiff = mix(1., .25, trimmed);
  for (int i = 0; i < 6; i++) {
    vec2 away = root - uPush[i].xy; float d = length(away), r = uPush[i].z;
    if (d < r) { float k = 1. - d / r; lean += away / max(d, .05) * k * 2.6 * uPush[i].w; tall *= 1. - .40 * k * uPush[i].w; }
  }
  vec2 sweep = root - uSwipe.xy; float sd = length(sweep);
  lean += vec2(-sweep.y, sweep.x) / max(sd, .1) * smoothstep(1.4, .0, abs(sd - uSwipe.z)) * uSwipe.w;
  lean *= stiff;
  float bend = length(lean); vec2 dir = lean / max(bend, 1e-4); bend = min(bend, 1.5);
  // A blade is an arc of a circle: it keeps its length when it bends.
  float a = bend * t, out_ = bend > .01 ? (1. - cos(a)) / bend : 0., up = bend > .01 ? sin(a) / bend : t;
  float thin = side * wide * pow(1. - t * .86, .75);
  vec3 p = vec3(root.x, w.r - .03, root.y) + vec3(dir.x * out_, up, dir.y * out_) * tall + vec3(across.x, 0., across.y) * thin;
  vec3 stem = normalize(vec3(dir.x * sin(a), cos(a), dir.y * sin(a)));
  vec3 flatN = normalize(cross(vec3(across.x, 0., across.y), stem)); if (dot(flatN, cameraPosition - p) < 0.) flatN = -flatN;
  vNormalW = normalize(flatN * .55 + vec3(0., .9, 0.) + vec3(across.x, 0., across.y) * side * .30);
  vec3 base = tone.rgb * tone.rgb;
  vColor = base * (.84 + .36 * aMore.y); vColor = mix(vColor, vec3(.52, .40, .12), step(.955, aMore.y) * .65);
  vT = t; vShine = blow; vAt = p;
  vDeep = mix(.30, 1., smoothstep(16., 60., far));            // roots fade to the far field colour
  vDeep = mix(vDeep, .9, trimmed);
  vDeep = mix(.95, vDeep, smoothstep(.15, .85, w.g));          // lone blades at the path stand in the light
  vec4 worldPosition = vec4(root.x, w.r + tall * .45, root.y, 1.), mvPosition = viewMatrix * vec4(p, 1.);
  vec3 transformedNormal = vec3(0., 1., 0.);
  #include <shadowmap_vertex>
  gl_Position = projectionMatrix * mvPosition;
}`;
const BLADE_FRAGMENT = /* glsl */`
#include <common>
#include <packing>
uniform bool receiveShadow;
#include <shadowmap_pars_fragment>
varying vec3 vColor; varying vec3 vAt; varying vec3 vNormalW; varying float vT; varying float vShine; varying float vDeep;
${AIR}
uniform vec3 uSkylight, uSunlight;
void main() {
  float shade = 1.;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    vec3 q = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
    if (all(lessThan(abs(q - .5), vec3(.499)))) shade = texture(directionalShadowMap[0], vec3(q.xy, q.z - .0012));
  #endif
  vec3 v = normalize(cameraPosition - vAt), n = normalize(vNormalW);
  float nl = dot(n, uSun), through = pow(max(dot(-v, uSun), 0.), 2.5);
  float tip = vT * vT;
  vec3 c = vColor * mix(vDeep, 1.22, smoothstep(0., .85, vT));
  vec3 fill = uSkylight * vec3(1., .45 / .435, .62 / .60) * mix(.75, 1.15, vT);
  vec3 sun = uSunlight * vec3(1., 1., .62 / .68);
  float band = smoothstep(.0, .34, nl) * .74 + smoothstep(.42, .72, nl) * .30;
  vec3 light = fill + sun * shade * band * mix(.55, 1., vT);
  c *= light;
  // Sun shining through the upper blade, and silver backs where a gust lays the field over.
  c += vColor * (uSunlight * vec3(2.3 / 1.42, 1.75 / 1.06, .45 / .68)) * through * shade * tip * 1.25;
  c += (uSunlight * vec3(.95 / 1.42, .78 / 1.06, .40 / .68)) * vShine * smoothstep(.45, 1., vT) * (.10 + .16 * shade) * (.45 + .55 * through);
  gl_FragColor = vec4(air(c, vAt), 1.);
}`;

export async function makeGrass(landscape, tone, random, breathe, phone) {
  const group = new THREE.Group(), seeds = await bladeSeeds(random, breathe), chunks = [], ids = [];
  group.name = 'grass';
  const block = phone ? BLOCK / 2 : BLOCK, half = phone ? 2 : 4;
  const cut = new Uint8Array(AREA.w * CUT * AREA.d * CUT);
  const cutTexture = new THREE.DataTexture(cut, AREA.w * CUT, AREA.d * CUT, THREE.RedFormat);
  cutTexture.minFilter = cutTexture.magFilter = THREE.LinearFilter;
  cutTexture.needsUpdate = true;
  const uCut = { value: cutTexture };
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    ...air, ...world, uTime: shared.uTime, uCut, uTone: { value: tone }, uDensity: { value: 1 }, uPixel: { value: .001 },
    uPush: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, .01, 0)) }, uSwipe: { value: new THREE.Vector4(0, 0, 1, 0) }
  };
  const base = new THREE.ShaderMaterial({ vertexShader: BLADE_VERTEX, fragmentShader: BLADE_FRAGMENT, side: THREE.DoubleSide, lights: true, uniforms });
  for (let cz = AREA.z0 + CHUNK / 2; cz < AREA.z0 + AREA.d; cz += CHUNK) for (let cx = AREA.x0 + CHUNK / 2; cx < AREA.x0 + AREA.w; cx += CHUNK) {
    await breathe();
    let grows = false, low = 99, high = -99;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const x = cx - 4 + i * 2, z = cz - 4 + j * 2;
      if (land(x, z) < .4 && !(walk(x, z) < -1 && z < 0)) grows = true;
      const y = landscape.heights[(z - AREA.z0) / STEP * (AREA.w / STEP + 1) + (x - AREA.x0) / STEP];
      low = Math.min(low, y); high = Math.max(high, y);
    }
    if (!grows) continue;
    const quarter = Math.floor(random() * 4) * Math.PI / 2;
    if (!landscape.grows(cx - 4, cz - 4, CHUNK)) continue;
    const c = Math.round(Math.cos(quarter)), s = Math.round(Math.sin(quarter));
    const lists = Array.from({ length: phone ? 4 : 1 }, () => []);
    for (let i = 0; i < MOST; i++) {
      const k = i * 8, x = seeds[k] / 65535 * CHUNK - 4, z = seeds[k + 1] / 65535 * CHUNK - 4;
      const dx = c * x - s * z, dz = s * x + c * z;
      const cover = landscape.grassCover(cx + dx, cz + dz);
      // Give the GPU filter room to round at the edge of the mask.
      if (cover + .002 >= seeds[k + 4] / 65535 * .85 + .04) {
        const quadrant = phone ? Number(dx >= 0) + Number(dz >= 0) * 2 : 0;
        lists[quadrant].push(i);
      }
    }
    const sphere = new THREE.Sphere(new THREE.Vector3(cx, (low + high) / 2 + .4, cz), 6.4 + (high - low) / 2);
    const patches = [];
    for (let i = 0; i < lists.length; i++) {
      if (!lists[i].length) continue;
      const x = cx + (phone ? (i % 2 ? 2 : -2) : 0), z = cz + (phone ? (i < 2 ? -2 : 2) : 0);
      const first = ids.length;
      ids.push(...lists[i]);
      const bounds = phone ? new THREE.Box3(new THREE.Vector3(x - 3.5, low - .6, z - 3.5), new THREE.Vector3(x + 3.5, high + 2.4, z + 3.5)) : null;
      patches.push({ x, z, bounds, first, end: ids.length });
    }
    if (patches.length) chunks.push({ sphere, c, s, patches });
  }
  const list = new Uint16Array(ids);
  uniforms.uSeeds = { value: table(seeds, THREE.RGBAIntegerFormat, 4) };
  uniforms.uBlades = { value: table(list, THREE.RedIntegerFormat, 1) };
  const capacity = chunks.flatMap(chunk => chunk.patches).reduce((sum, { first, end }) => sum + Math.ceil((end - first) / block), 0);
  const shapes = [[0, 36, 70], [0, 55], [0]];
  const batches = shapes.map(rows => bladeBatch(rows, capacity, block, base));
  for (const batch of batches) group.add(batch.mesh);
  let changed = false;
  return {
    group, uniforms, uCut,
    /** Cuts a sector; returns the spots that lost tall grass, for flying leaves. */
    cut(x, z, fx, fz, reach, half, grassAt) {
      const spots = [];
      const r = Math.ceil(reach * CUT), ci = Math.floor((x - AREA.x0) * CUT), cj = Math.floor((z - AREA.z0) * CUT), w = AREA.w * CUT;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const dx = i / CUT, dz = j / CUT, d = Math.hypot(dx, dz);
        if (d > reach || d > .3 && dx * fx + dz * fz < d * Math.cos(half)) continue;
        const k = (cj + j) * w + ci + i;
        if (!(k >= 0 && k < cut.length) || cut[k] > 120) continue;
        cut[k] = 215 + Math.floor(random() * 40);
        changed = true;
        if (random() < .30 && grassAt(x + dx, z + dz) > .4) spots.push([x + dx, z + dz]);
      }
      return spots;
    },
    regrow() { cut.fill(0); changed = true; },
    update(camera, tier, tall, frustum, share = 1) {
      if (changed) { cutTexture.needsUpdate = true; changed = false; }
      const density = tier.grass * share, slope = 2 * Math.tan(camera.fov * Math.PI / 360);
      uniforms.uDensity.value = density;
      uniforms.uPixel.value = slope / tall;
      const detail = clamp(Math.sqrt(density / .74 * .00115 * tier.h / slope), MIN_DETAIL, 1.25);
      // Dense tiers keep the extra bend farther out, where more blades overlap.
      const fine = clamp((density - .5) / .24, 0, 1);
      const mid = (phone ? 4 : NEAR + fine * 13) * detail;
      const far = (phone ? 10 : FAR + fine * 20) * detail, eye = camera.position;
      for (const batch of batches) batch.count = 0;
      for (const { sphere, c, s, patches } of chunks) {
        if (!frustum.intersectsSphere(sphere)) continue;
        const { x, z } = sphere.center;
        const near = squareDistance(eye, x, z, 4);
        const shape = near < mid ? 0 : near < far ? 1 : 2, batch = batches[shape];
        const bend = shape === 0 ? smoothstep(mid - 3, mid, near) : smoothstep(far - 5, far, near);
        const array = batch.instances.array, corners = shapes[shape].length * 2 + 1;
        for (const patch of patches) {
          if (patch.bounds && !frustum.intersectsBox(patch.bounds)) continue;
          const distance = squareDistance(eye, patch.x, patch.z, half);
          const count = bladeCount(list, patch.first, patch.end, Math.ceil(MOST * density * keepAt(distance)));
          for (let i = 0; i < count; i += block) {
            const k = batch.count++ * 8;
            array[k] = x; array[k + 1] = z; array[k + 2] = c; array[k + 3] = s;
            array[k + 4] = patch.first + i; array[k + 5] = Math.min(block, count - i);
            array[k + 6] = bend; array[k + 7] = corners;
          }
        }
      }
      for (const { geometry, instances, mesh, count } of batches) {
        mesh.visible = count > 0;
        geometry.instanceCount = count;
        instances.clearUpdateRanges();
        if (!count) continue;
        instances.addUpdateRange(0, count * 8);
        instances.needsUpdate = true;
      }
    }
  };
}

// ---------------------------------------------------------------- flowers: a few kinds in drifts
export async function makeFlowers(grassAt, uCut, random, breathe) {
  const group = new THREE.Group();
  const kinds = [
    { color: 0xf6ead2, heart: 0xe9a53a, n: 1500, scale: .72, bias: 0 },
    { color: 0xe8b23c, heart: 0xb86a20, n: 900, scale: .62, bias: 30 },
    { color: 0x9a86c8, heart: 0xf0dca0, n: 900, scale: .66, bias: 60 }
  ];
  // Five petals round a heart, a thin stem.
  const positions = [], tone = [], index = [];
  const push = (x, y, z, t) => { positions.push(x, y, z); tone.push(t); return positions.length / 3 - 1; };
  const s0 = push(-.012, 0, 0, 2), s1 = push(.012, 0, 0, 2), s2 = push(0, .62, 0, 2);
  index.push(s0, s1, s2);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * 6.283, c = Math.cos(a), s = Math.sin(a), q = .55;
    const p0 = push(0, .62, 0, .6), p1 = push(Math.cos(a - q) * .075, .645, Math.sin(a - q) * .075, 0), p2 = push(c * .13, .705, s * .13, 0), p3 = push(Math.cos(a + q) * .075, .645, Math.sin(a + q) * .075, 0);
    index.push(p0, p2, p1, p0, p3, p2);
  }
  const hub = push(0, .672, 0, 1), rim = [];
  for (let i = 0; i < 5; i++) rim.push(push(Math.cos(i / 5 * 6.283) * .035, .655, Math.sin(i / 5 * 6.283) * .035, 1));
  for (let i = 0; i < 5; i++) index.push(hub, rim[(i + 1) % 5], rim[i]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  geometry.setIndex(index);
  const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const kind of kinds) {
    const mesh = new THREE.InstancedMesh(geometry, toon({
      key: 'flower', color: kind.color, side: THREE.DoubleSide, uniforms: { uHeart: { value: new THREE.Color(kind.heart) }, uCut },
      vertexHead: 'attribute float tone; varying float vTone; uniform sampler2D uCut;\n' + GUST,
      head: MEADOW,
      vertex: /* glsl */`
vTone = tone;
vec2 root = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xz;
float blow = gust(root, uTime), k = transformed.y * transformed.y;
transformed *= 1. - step(.4, texture2D(uCut, worldUv(root)).r);
vec3 push_ = inverse(mat3(instanceMatrix)) * vec3(.86, 0., .51) * (.12 + blow * .75 + sin(uTime * 3. + root.x * 3.) * .06) * k * .8;
transformed += push_; transformed.y -= length(push_) * .35;`,
      albedo: 'diffuseColor.rgb = vTone > 1.5 ? meadow(vAt.xz) * .9 : mix(diffuseColor.rgb, uHeart, clamp(vTone, 0., 1.)); n = normalize(n * .4 + vec3(0., 1., 0.));\n',
      after: 'outgoingLight += diffuseColor.rgb * (uSunlight * vec3(.9 / 1.42, .6 / 1.06, .3 / .68)) * pow(max(dot(-v, uSun), 0.), 3.) * .6;'
    }), kind.n);
    // The fragment side needs the varying too.
    const compile = mesh.material.onBeforeCompile;
    mesh.material.onBeforeCompile = shader => { compile(shader); shader.fragmentShader = 'varying float vTone; uniform vec3 uHeart;\n' + shader.fragmentShader; };
    let placed = 0, guard = 0;
    while (placed < kind.n && guard++ < 60) {
      await breathe();
      const cx = -26 + random() * 52, cz = 6 + random() * 92, spread = 1.2 + random() * 3.2;
      const many = 10 + random() * 46;
      for (let i = 0; i < many && placed < kind.n; i++) {
        const a = random() * 6.283, r = Math.sqrt(random()) * spread, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (grassAt(x, z) < .6 || land(x, z) > -1) continue;
        const s = kind.scale * (.95 + random() * .5);
        matrix.compose(new THREE.Vector3(x, height(x, z), z), q.setFromAxisAngle(up, random() * 6.283), new THREE.Vector3(s, .95 + random() * .4, s));
        mesh.setMatrixAt(placed++, matrix);
      }
    }
    mesh.count = placed;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

// ---------------------------------------------------------------- wind-bent trees
const IVY = [[-6.6, 9.6, 3.2, 1.5, 1.0, .5], [-4.4, 7.4, 3.0, .9, 1.3, .4], [4.9, 5.6, 3.5, 1.2, 1.2, .45], [-12.6, 3.8, 2.7, 1.7, .9, .5], [12.6, 3.6, 2.7, 1.3, .9, .5], [-9.3, 2.0, 3.9, 1.0, .7, .8], [8.6, 2.0, 4.0, 1.2, .8, .8], [15.8, 1.9, 4.2, 1.3, .9, .9],
  [-13.2, 3.7, -19.5, .45, 1.1, 1.7], [13.2, 3.5, -21.5, .45, 1.1, 1.8], [-10.2, 3.6, -32.2, 1.3, 1.1, .8], [10.0, 3.7, -32.6, 1.3, 1.2, .8], [-4.9, 4.4, -3.2, .45, 1.1, 1.4]];
export async function makeTrees(random, breathe) {
  const group = new THREE.Group(), bark = [], leafAt = [], leafN = [], leafUv = [], leafS = [], leafI = [];
  const wood = { p: [], n: [], i: [] };
  const tube = (points, radii, sides) => {
    let last = null;
    const first = wood.p.length / 3;
    points.forEach((p, i) => {
      const d = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
      last = last ? last.clone().addScaledVector(d, -last.dot(d)).normalize() : new THREE.Vector3(1, 0, 0).addScaledVector(d, -d.x).normalize();
      const b = d.clone().cross(last);
      for (let k = 0; k <= sides; k++) {
        const a = k / sides * 6.283, n = last.clone().multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
        const r = radii[i] * (1 + .16 * Math.sin(a * 3 + i));
        wood.p.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
        wood.n.push(n.x, n.y, n.z);
      }
    });
    for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < sides; k++) {
      const a = first + i * (sides + 1) + k, b = a + sides + 1;
      wood.i.push(a, a + 1, b, a + 1, b + 1, b);
    }
  };
  const cloud = (c, rx, ry, rz, many, crown) => {
    for (let i = 0; i < many; i++) {
      const u = random() * 2 - 1, a = random() * 6.283, s = Math.sqrt(1 - u * u), r = .62 + .38 * Math.sqrt(random());
      const n = new THREE.Vector3(Math.cos(a) * s, u, Math.sin(a) * s), p = new THREE.Vector3(c.x + n.x * rx * r, c.y + n.y * ry * r, c.z + n.z * rz * r);
      const size = .34 + random() * .36, k = leafAt.length / 3;
      const round = p.clone().sub(crown).normalize().multiplyScalar(.65).add(n).normalize();
      const t = new THREE.Vector3(random() - .5, random() - .5, random() - .5).cross(n).normalize(), b = n.clone().add(new THREE.Vector3(random() - .5, random() - .5, random() - .5)).cross(t).normalize();
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        leafAt.push(p.x + (t.x * x + b.x * y) * size, p.y + (t.y * x + b.y * y) * size, p.z + (t.z * x + b.z * y) * size);
        leafN.push(round.x, round.y, round.z);
        leafUv.push(x * .5 + .5, y * .5 + .5);
        leafS.push(random() * .999 + (u < -.3 ? 2 : u < .25 ? 1 : 0));
      }
      leafI.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  };
  for (const c of COLLIDERS) {
    await breathe();
    if (c.name !== 'tree') continue;
    const y = height(c.x, c.z) - .3, tall = 4.6 + random() * 1.9, lean = new THREE.Vector3(.86, 0, .51).multiplyScalar(1.3 + random() * 1.1);
    const trunk = [0, .22, .45, .68, .86, 1].map((t, i) => new THREE.Vector3(c.x + lean.x * t * t + Math.sin(i * 2.1 + c.x) * .16, y + tall * t, c.z + lean.z * t * t + Math.cos(i * 1.7 + c.z) * .16));
    tube(trunk, [.62, .36, .29, .24, .18, .08].map(r => r * (.85 + random() * .2)), 9);
    const crown = trunk[4].clone().add(new THREE.Vector3(.5, .2, .3));
    for (let i = 0; i < 7; i++) {
      const from = trunk[i < 3 ? 3 : 4], a = i / 7 * 6.283 + random() * .7, out = 1.5 + random() * 1.1;
      const to = new THREE.Vector3(from.x + Math.cos(a) * out + lean.x * .55, from.y + .55 + random() * 1.2, from.z + Math.sin(a) * out + lean.z * .55);
      const mid = from.clone().lerp(to, .5).add(new THREE.Vector3(0, -.14 + random() * .2, 0));
      tube([from, mid, to], [.14, .09, .035], 6);
      cloud(to, 1.25 + random() * .5, .62 + random() * .28, 1.2 + random() * .5, 110, crown);
    }
    cloud(trunk[5].clone().add(new THREE.Vector3(lean.x * .2, .45, lean.z * .2)), 1.7, .85, 1.6, 170, crown);
  }
  // Ivy on the old walls, low bushes at their foot.
  const up = new THREE.Vector3(0, 1, 0);
  for (const [x, y, z, w, h, d] of IVY) {
    await breathe();
    const c = new THREE.Vector3(x, y, z), many = Math.round(34 * w * h);
    cloud(c, w, h, d, many, c.clone().addScaledVector(up, -h));
    if (h > 1) for (let i = 0; i < 3; i++) cloud(new THREE.Vector3(x + (random() - .5) * w * 1.5, y - h * (1 + random() * .5), z), w * .28, h * .5, d, 16, c);
  }
  bark.push(new THREE.BufferGeometry());
  bark[0].setAttribute('position', new THREE.Float32BufferAttribute(wood.p, 3));
  bark[0].setAttribute('normal', new THREE.Float32BufferAttribute(wood.n, 3));
  bark[0].setIndex(wood.i);
  const trunks = new THREE.Mesh(bark[0], toon({ key: 'bark', albedo: 'diffuseColor.rgb = mix(vec3(.17, .115, .10), vec3(.46, .33, .24), vnoise(vec2((vAt.x + vAt.z) * 6., vAt.y * 1.6)) * .8 + vnoise(vAt.xz * 9.) * .2);' }));
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(leafAt, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(leafN, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(leafUv, 2));
  leaves.setAttribute('tone', new THREE.Float32BufferAttribute(leafS, 1));
  leaves.setIndex(leafI);
  const spray = leafTexture(random);
  const sway = /* glsl */`
float blow = gust(transformed.xz, uTime);
transformed += vec3(.86, 0., .51) * (blow * .22 + sin(uTime * 2.3 + transformed.x * 1.7 + transformed.y) * .035);
transformed.y += sin(uTime * 3.1 + transformed.z * 2.3 + tone * 9.) * .03;`;
  const material = toon({
    key: 'leaf', map: spray, side: THREE.DoubleSide, vertexHead: `attribute float tone; varying float vTone;\n${GUST}`, vertex: `vTone = tone;\n${sway}`,
    albedo: /* glsl */`
if (texture2D(map, vMapUv).a < .5) discard;
n = normalize((vec4(vNormal, 0.) * viewMatrix).xyz);                 // one rounded crown, not a pile of cards
float low = floor(vTone), own = fract(vTone);
diffuseColor.rgb = mix(vec3(.16, .27, .055), vec3(.42, .42, .07), own) * mix(1.12, .62, low * .5);
diffuseColor.rgb *= .82 + .36 * texture2D(map, vMapUv).g;
ao = mix(1., .55, low * .5);`,
    after: 'outgoingLight += diffuseColor.rgb * (uSunlight * vec3(1.9 / 1.42, 1.35 / 1.06, .45 / .68)) * pow(max(dot(-v, uSun), 0.), 2.2) * .95 * getShadowMask();'
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = shader => { compile(shader); shader.fragmentShader = 'varying float vTone;\n' + shader.fragmentShader; };
  const foliage = new THREE.Mesh(leaves, material);
  foliage.customDepthMaterial = new THREE.MeshDepthMaterial({ alphaMap: spray.userData.mask, alphaTest: .5, side: THREE.DoubleSide });
  for (const mesh of [trunks, foliage]) { mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); }
  return group;
}

// A spray of leaves drawn once on a canvas. Green holds the light, alpha the shape.
function leafTexture(random) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  const leaf = (x, y, a, s, v) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(s, s);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(16, -20, 42, -16, 60, 0);
    g.bezierCurveTo(42, 16, 16, 18, 0, 0);
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 46; i++) {
    const a = random() * 6.283, r = Math.sqrt(random()) * 74;
    leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, a + (random() - .5) * 1.5, .55 + random() * .42, 120 + i * 2.6 | 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const mask = document.createElement('canvas');
  mask.width = mask.height = 128;
  const m = mask.getContext('2d');
  m.fillStyle = '#000';
  m.fillRect(0, 0, 128, 128);
  m.filter = 'brightness(4)';
  m.drawImage(canvas, 0, 0, 128, 128);
  texture.userData.mask = new THREE.CanvasTexture(mask);
  return texture;
}
