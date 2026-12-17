// The island as pure functions: height, where you can walk, what blocks you, where things stand.
// Plane x/z, y up, 1 unit is about 1 m. North (towards the temple) is -z.

import { box, circle, clamp, fbm, makeGround, mix, noise, smin, smoothstep } from '../../geometry.js';

export const SEA = 0;
export const FLOOR = 1.6;                       // height of the ruin floor
export const COURT = { x: 0, z: -23, r: 13 };
export const PLACES = {
  start: { x: -12, z: 86, fx: .28, fz: -.96 },
  shore: { x: -11.5, z: 106.5, fx: -.94, fz: -.34 },    // the cove below the start; a ledge in the cliff leads up from it
  puzzle: { x: -2.6, z: 27, fx: 0, fz: -1 },
  court: { x: 0, z: -12.6, fx: 0, fz: -1 },
  warden: { x: 0, z: -15.4, fx: 0, fz: -1 },
  puzzleLine: 29,                               // crossing it starts the puzzle step
  courtLine: -12.2,                             // crossing it closes the court
  source: { x: 8, z: 20, dx: 0, dz: -1 },
  mirrorA: { x: 8, z: 11.5 },
  mirrorB: { x: 0, z: 11.5 },
  eye: { x: 0, z: 2.75 },
  chest: { x: 0, z: -4.6 },
  bigChest: { x: 0, z: -22 },
  statue: { x: 0, z: -32.2 },
  temple: { x: 16, z: -190, y: 24 },
  blobs: [{ x: 2.5, z: 60 }, { x: 5.5, z: 40 }],
  spawns: [
    { x: -8.6, z: -29.5 }, { x: 8.6, z: -29.5 }, { x: -11, z: -22 }, { x: 11, z: -22 }, { x: 0, z: -29.2 }
  ]
};

// The trodden path, from the start to the gate.
export const PATH = [[-12.6, 92], [-11.5, 82], [-5, 71], [2.5, 62], [7, 51], [6, 39], [0, 30], [-2.8, 22], [-2.9, 13], [-1, 7], [0, 2], [0, -10]];

// The way up from the cove, a ledge along the foot of the cliff: x, z, height.
const RAMP = [[-13, 106, .75], [-18.6, 104.2, .95], [-20.4, 101.6, 1.7], [-18, 99.9, 2.6], [-6.5, 99.9, 6.7], [-3.6, 98.4, 7.4], [-4.4, 94.6, 7.7]];

// Solid things you slide along. `gate` boxes count only while that gate is shut.
const wall = (x0, x1, z0, z1) => ({ box: true, x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 });
export const COLLIDERS = [
  wall(-17, -2.1, .9, 2.7), wall(2.1, 17, .9, 2.7),           // front wall
  { ...wall(-2.1, 2.1, 1.3, 2.3), gate: 'front' },
  { ...wall(-3.4, 3.4, -11.6, -10.8), gate: 'court' },
  { ...wall(-2.6, 2.6, -36.6, -35.4), gate: 'far' },
  { x: 8, z: 20, r: .85, name: 'source' },
  { x: 8, z: 11.5, r: .62, name: 'mirrorA' },
  { x: 0, z: 11.5, r: .62, name: 'mirrorB' },
  { x: 0, z: -4.6, r: .75, name: 'chest' },
  { x: -7, z: -16.6, r: .8, name: 'pillar' }, { x: 7, z: -16.6, r: .8, name: 'pillar' },
  { x: -7, z: -29.4, r: .8, name: 'pillar' }, { x: 7, z: -29.4, r: .8, name: 'pillar' },
  // Meadow: standing stones, boulders and tree trunks.
  { x: -18, z: 72, r: 1.5, name: 'boulder' }, { x: 13.5, z: 63, r: 1.2, name: 'boulder' },
  { x: -7.5, z: 50, r: 1, name: 'menhir' }, { x: -12, z: 46.5, r: 1.1, name: 'menhir' }, { x: 15, z: 33, r: 1.5, name: 'boulder' },
  { x: -10.5, z: 17, r: 1, name: 'menhir' },
  { x: -21, z: 59, r: .55, name: 'tree' }, { x: 17, z: 51, r: .6, name: 'tree' }, { x: -13.5, z: 31, r: .6, name: 'tree' },
  { x: 2.5, z: 79, r: .5, name: 'tree' }, { x: 21, z: 44, r: .5, name: 'tree' }, { x: -15, z: 24, r: .5, name: 'tree' }
];

const meadow = (x, z) => smin(smin(circle(x, z, -9, 78, 18), circle(x, z, 1, 54, 24), 12), circle(x, z, 0, 21, 19.5), 12);

/** How far the ramp is and how high the way is there. Near a bend both of its sides count, so there is no step. */
function ramp(x, z) {
  let gap = Infinity, sum = 0, weight = 0;
  for (let i = 1; i < RAMP.length; i++) {
    const [ax, az, ay] = RAMP[i - 1], [bx, bz, by] = RAMP[i], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const far = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const near = 1 / (.02 + far * far) ** 2;
    gap = Math.min(gap, far);
    sum += mix(ay, by, t) * near;
    weight += near;
  }
  return { gap, y: sum / weight };
}
const cove = (x, z) => circle(x, z, -12.6, 106.3, 3.4);

/** Below zero where you may stand. Distance to the edge, close to metric near it. */
export function walk(x, z) {
  return Math.min(
    Math.max(meadow(x, z), 1.2 - z),
    z > 80 ? Math.min(ramp(x, z).gap - 1.5, cove(x, z)) : Infinity,
    box(x, z, -4.6, 4.6, -10.6, 3),
    box(x, z, -3.2, 3.2, -13, -9),
    circle(x, z, COURT.x, COURT.z, COURT.r),
    box(x, z, -2.5, 2.5, -41, -34),
    circle(x, z, 0, -44, 7)
  );
}

function raised(x, z) {
  const wobble = (fbm(x * .11 + 3, z * .11) - .5) * 5;
  const front = meadow(x, z) - 2.4;
  const back = smin(circle(x, z, 0, -17, 19), circle(x, z, 0, -44, 9.5), 10);
  return smin(front, back, 10) - Math.max(0, wobble + .6);
}

/** Below zero on the raised land, above zero on the cliff, the beach and in the sea. */
export const land = (x, z) => z < 90 ? raised(x, z) : Math.max(raised(x, z), 3.4 - ramp(x, z).gap);

function wild(x, z) {
  const d = raised(x, z);
  const far = smoothstep(8, 84, z);
  let top = FLOOR + far * 6.2;
  const rough = smoothstep(4, 18, z);
  top += rough * ((fbm(x * .06, z * .06) - .45) * 3 + (noise(x * .23, z * .23) - .5) * .5);
  top += 1.1 * Math.exp(-((x + 11) ** 2 + (z - 84) ** 2) / 130);       // the start rise
  // Worn path, slightly sunk.
  top -= rough * .16 * (1 - smoothstep(.6, 1.9, pathDistance(x, z)));
  if (d < -1.2) return top;
  // Grass lip, rock face, then a sand or stone foot that runs under the sea.
  const bay = smoothstep(.42, .62, noise(x * .045 + 9, z * .045 + 4));  // 1 = gentle beach, 0 = cliff
  const run = mix(2.6, 8.5, bay);
  const drop = smoothstep(-1.2, run, d);
  const foot = mix(-.2, .75, bay) - Math.max(0, d - run) * mix(.3, .13, bay) - .25 * noise(x * .5, z * .5);
  return mix(top, foot, drop);
}

export function height(x, z) {
  const top = wild(x, z);
  if (z < 90 || z > 118) return top;
  // A flat shelf of sand that runs out under the sea, then the ramp with steep sides.
  const beach = .75 - .2 * Math.max(0, z - 107.5) ** 2 - .12 * noise(x * .5, z * .5);
  const sand = mix(beach, top, smoothstep(.2, 4.5, cove(x, z)));
  const { gap, y } = ramp(x, z);
  return mix(y, sand, smoothstep(1.6, 2.9, gap));
}

export function pathDistance(x, z) {
  let best = Infinity;
  for (let i = 1; i < PATH.length; i++) {
    const [ax, az] = PATH[i - 1], [bx, bz] = PATH[i], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export const { settle, slide, raycast } = makeGround({ walk, colliders: COLLIDERS });

export const ground = {
  height: (x, z) => z < 1.4 ? FLOOR : height(x, z),
  walk, hole: () => false, colliders: COLLIDERS, settle, slide, raycast
};
