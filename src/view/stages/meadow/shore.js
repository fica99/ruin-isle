// The shore scene after the night: a red cloak in the foam, a new hero takes it, the temple waits far away.
// A shot is a function of the scene's own time, so a skip or a slow device never changes what is seen.
import * as THREE from 'three';
import { clamp, smoothstep } from '../../../geometry.js';
import { height } from './land.js';

const COLUMNS = 9, ROWS = 9;
const CLOAK = { x: -10.7, z: 109.35 };            // where the last wave left it, in the foam
// The menu's picture: out over the sea, the hero small in the cove, the path up the cliff, the far temple above it.
const REST = { at: new THREE.Vector3(-14, 10.5, 131), to: new THREE.Vector3(-14, 5, 80), lens: 38 };
export const SHORE_LONG = 9.2;                   // seconds; reduced motion keeps the same beats
const ease = t => t * t * (3 - 2 * t);
const part = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));

export function makeShore({ toon }) {
  const n = COLUMNS * ROWS, at = new Float32Array(n * 3), uv = new Float32Array(n * 2), index = [];
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLUMNS; i++) {
    const k = j * COLUMNS + i;
    uv[k * 2] = i / (COLUMNS - 1);
    uv[k * 2 + 1] = j / (ROWS - 1);
    if (i && j) index.push(k - COLUMNS - 1, k - 1, k - COLUMNS, k - COLUMNS, k - 1, k);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const cloak = new THREE.Mesh(geometry, toon({ key: 'shore-cloak', color: 0x9e3524, side: THREE.DoubleSide }));
  cloak.frustumCulled = false;
  cloak.castShadow = cloak.receiveShadow = true;
  const group = new THREE.Group();
  group.add(cloak);
  const sand = Math.max(.05, height(CLOAK.x, CLOAK.z)),        // floats where the sand goes under
    hand = new THREE.Vector3(), side = new THREE.Vector3();
  // The low eye at the waterline and where it looks along the sand.
  const low = new THREE.Vector3(CLOAK.x + .55, sand + .62, CLOAK.z + 1.5);     // high enough to see the sand under his boots
  const rest = new THREE.Vector3();
  const forward = new THREE.Vector3(CLOAK.x - .25 - low.x, 0, CLOAK.z - 1.6 - low.z).normalize();

  // Three authored poses blended by the scene: lying in the foam, hanging from a hand, spread over the lens.
  function pose(t, time, eye, forward) {
    const lift = part(t, 3.3, 4.3), sweep = part(t, 4.3, 5.0);
    side.set(forward.z, 0, -forward.x).normalize();
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLUMNS; i++) {
      const k = (j * COLUMNS + i) * 3, u = i / (COLUMNS - 1) - .5, v = j / (ROWS - 1);
      // Lying: a loose fold that the foam lifts and lets go.
      const wave = Math.sin(time * 1.7 - v * 3.1 + u * 1.3) * .045 + Math.sin(time * 2.9 + u * 5) * .015;
      // Crumpled: two folds across it and a corner turned under.
      const fold = Math.max(0, Math.sin(u * 7.5 + v * 2.2)) * .07 + Math.max(0, Math.sin(v * 6.3 - u * 1.4 + 1)) * .05;
      let x = CLOAK.x + u * .9 + Math.sin(v * 3) * .08 - fold * .3, y = sand + .02 + (fold + wave) * (1 - lift), z = CLOAK.z + (v - .5) * 1.0 + u * u * .12;
      // Hanging: from the hand, falling straight with a slow swing.
      const hx = hand.x + u * .85 * (1 - v * .25) + Math.sin(time * 2 + v * 2) * .04 * v, hy = hand.y - v * .95, hz = hand.z + Math.sin(v * 2.4 + time * 1.3) * .06;
      x += (hx - x) * lift; y += (hy - y) * lift; z += (hz - z) * lift;
      // Spread: thrown at the eye, wide enough to hide the cut behind it.
      if (sweep > 0) {
        const d = .14 + (1 - sweep) * 1.6, w = 1.4 + sweep * 2.2;
        const sx = eye.x + forward.x * d + side.x * (u * w + (1 - sweep) * 1.2), sy = eye.y + (.5 - v) * w * .9 + (1 - sweep) * 1.2 + Math.sin(u * 6 + time * 3) * .05, sz = eye.z + forward.z * d + side.z * (u * w + (1 - sweep) * 1.2);
        x += (sx - x) * sweep; y += (sy - y) * sweep; z += (sz - z) * sweep;
      }
      at[k] = x; at[k + 1] = y; at[k + 2] = z;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  return {
    group, long: SHORE_LONG,
    reset() { cloak.visible = false; },
    /**
     * One step of the scene at time t (seconds). Writes the shot into rig.shot and gives the order the hero walks by,
     * or null. `time` is the picture's clock for the foam.
     */
    frame(t, time, run, rig, calm) {
      const h = run.hero, s = rig.shot;
      hand.set(h.x + h.fx * .35, (h.y ?? sand) + 1.0, h.z + h.fz * .35);
      // Reduced motion: the cloak lies still in the foam and is gone after the calm fade (main dips the picture).
      cloak.visible = calm ? t < 4.95 : t < 5.0;           // calm: gone only while the picture is dark
      if (cloak.visible) pose(calm ? 0 : t, calm ? 0 : time, low, forward);
      s.free = true;
      let order = null;
      if (t < 5.0) {
        // Low at the waterline, looking down the sand: the cloak in the foam, then two boots come to it.
        // The eye never rises above the knees: the cloak goes up out of the picture and comes back over the lens.
        s.on = 1;
        s.lens = rig.camera.aspect < 1 ? 48 : 34;          // a tall screen is narrow: its lens opens up
        s.at.copy(low);
        s.to.set(CLOAK.x - .3, sand + .08, CLOAK.z - 2.2);
        const gx = CLOAK.x - h.x, gz = CLOAK.z - .8 - h.z, far = Math.hypot(gx, gz);
        if (t > 1.1 && far > .15) order = { x: gx / far * .38, z: gz / far * .38 };
      } else {
        // Behind the cloth the hero has turned to the land; the eye draws back over the sea to the menu's picture.
        if (t < 5.3) order = { x: 0, z: -.12 };
        const rise = calm ? 1 : part(t, 5.0, SHORE_LONG);
        s.on = 1;
        // A tall screen looks lower and wider, so the hero stays clear of its bottom edge.
        const tall = rig.camera.aspect < 1;
        rest.copy(REST.to);
        if (tall) rest.y -= 8;
        s.at.set(h.x + .6, (h.y ?? sand) + 1.3, h.z + 2.6).lerp(REST.at, rise);
        s.to.set(h.x - 1, (h.y ?? sand) + 1.6, h.z - 6).lerp(rest, rise);
        const from = tall ? 62 : 44;
        s.lens = from + ((tall ? 60 : REST.lens) - from) * rise;
      }
      return order;
    }
  };
}

