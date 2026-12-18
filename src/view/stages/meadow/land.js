// The island as a texture: height, grass, path and shore.
import * as THREE from 'three';
import { clamp, fbm, noise, smoothstep } from '../../../geometry.js';
import { COURT, FLOOR, height, land, pathDistance, COLLIDERS, PLACES, walk, raycast } from '../../../levels/meadow/land.js';
import { NOISE, world } from '../../light.js';

export { COURT, FLOOR, height, COLLIDERS, PLACES, walk, land, raycast };
export const ground = (x, z) => z < 1.4 ? FLOOR : height(x, z);
// Where the ground's shader paints sand (grass.js), without its noise: low and near the sea. Footsteps follow it.
export const sandAt = (x, z) => smoothstep(1.25, .85, height(x, z)) * smoothstep(-1.5, .3, land(x, z)) > .5;

export const AREA = { x0: -44, z0: -64, w: 88, d: 176 };
export const STEP = .5;
export async function makeWorldTexture(breathe) {
  const w = AREA.w / STEP, h = AREA.d / STEP, data = new Uint16Array(w * h * 4);
  const half = THREE.DataUtils.toHalfFloat, heights = new Float64Array((w + 1) * (h + 1));
  for (let j = 0; j <= h; j++) {
    await breathe();
    for (let i = 0; i <= w; i++) heights[j * (w + 1) + i] = height(AREA.x0 + i * STEP, AREA.z0 + j * STEP);
    if (j === h) break;
    for (let i = 0; i < w; i++) {
      const x = AREA.x0 + (i + .5) * STEP, z = AREA.z0 + (j + .5) * STEP, k = (j * w + i) * 4;
      const shore = land(x, z), path = pathDistance(x, z);
      const court = Math.hypot(x - COURT.x, z - COURT.z);
      let grass = smoothstep(.4, -1.6, shore);
      grass *= smoothstep(.85, 1.9, path + (noise(x * .9, z * .9) - .5) * .9) * .9 + .1 * smoothstep(.5, 1.1, path);
      // Between the stones of the ruin only tufts find room.
      if (z < 1.2) grass *= smoothstep(14.2, 15.4, court) * (Math.abs(x) < 5.8 && z > -12 ? 0 : 1) * (Math.abs(x) < 4.4 && z < -35 ? .12 : 1);
      else if (z < 4.4) grass *= smoothstep(3.1, 4.2, z) * (Math.abs(x) < 3.6 ? 0 : 1);
      for (const c of COLLIDERS) if (!c.box && z > 3) grass *= smoothstep(c.r * .72, c.r + .35, Math.hypot(x - c.x, z - c.z));
      data[k] = half(height(x, z));
      data[k + 1] = half(grass);
      data[k + 2] = half(smoothstep(1.7, .35, path) * (z > 2 ? 1 : 0));
      data[k + 3] = half(shore);
    }
  }
  const cover = new Float32Array(w * h);
  for (let i = 0; i < cover.length; i++) cover[i] = THREE.DataUtils.fromHalfFloat(data[i * 4 + 1]);
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return {
    texture, heights,
    grassAt(x, z) {
      const i = Math.floor((x - AREA.x0) / STEP), j = Math.floor((z - AREA.z0) / STEP);
      return i < 0 || j < 0 || i >= w || j >= h ? 0 : cover[j * w + i];
    },
    grassCover(x, z) {
      const u = clamp((x - AREA.x0) / STEP - .5, 0, w - 1), v = clamp((z - AREA.z0) / STEP - .5, 0, h - 1);
      const i = Math.floor(u), j = Math.floor(v), k = j * w, next = Math.min(j + 1, h - 1) * w;
      const right = Math.min(i + 1, w - 1);
      return THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(cover[k + i], cover[k + right], u - i),
        THREE.MathUtils.lerp(cover[next + i], cover[next + right], u - i), v - j);
    },
    grows(x, z, size) {
      const i = (x - AREA.x0) / STEP, j = (z - AREA.z0) / STEP, n = size / STEP;
      // Linear filtering can bring grass across the edge of a square.
      for (let y = Math.max(0, j - 1); y < Math.min(h, j + n + 1); y++)
        for (let x = Math.max(0, i - 1); x < Math.min(w, i + n + 1); x++)
          if (data[(y * w + x) * 4 + 1]) return true;
      return false;
    }
  };
}

// Ground and blades use the same colours so they melt together.
export const MEADOW = /* glsl */`
vec3 meadow(vec2 p) {
  float a = vnoise(p * .055 + 3.), b = vnoise(p * .17 - 8.), c = vnoise(p * .62);
  vec3 col = mix(vec3(.130, .235, .050), vec3(.250, .330, .055), smoothstep(.25, .75, a));
  col = mix(col, vec3(.065, .185, .085), smoothstep(.52, .86, b) * .75);
  col = mix(col, vec3(.46, .38, .085), smoothstep(.60, .92, a * .6 + b * .25 + c * .25) * .7);
  return col;
}
`;

export const GUST = /* glsl */`
// Slow fronts of wind that roll over the field, 0..1.
float gust(vec2 p, float t) {
  vec2 w = vec2(.86, .51);
  vec2 q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
  float n = vnoise(vec2(q.x * .085 - t * .55, q.y * .032 + t * .03));
  float m = vnoise(vec2(q.x * .24 - t * 1.05, q.y * .11));
  return smoothstep(.30, .86, n * .72 + m * .34);
}
`;

export function paintGrass(renderer) {
  const target = new THREE.WebGLRenderTarget(AREA.w * 4, AREA.d * 4, { depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: world, depthTest: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: /* glsl */`
varying vec2 vUv; uniform vec4 uArea;
${NOISE}${MEADOW}
void main() {
  vec2 root = uArea.xy + vUv * uArea.zw;
  gl_FragColor = vec4(sqrt(meadow(root)), vnoise(root * .11 + 20.));
}`
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(before);
  quad.geometry.dispose();
  quad.material.dispose();
  return target;
}
