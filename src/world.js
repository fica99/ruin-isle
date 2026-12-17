// The island as pure functions: height, where you can walk, what blocks you, where things stand.
// Plane x/z, y up, 1 unit is about 1 m. North (towards the temple) is -z.

export const SEA = 0;
export const FLOOR = 1.6;                       // height of the ruin floor
export const COURT = { x: 0, z: -23, r: 13 };
export const PLACES = {
  start: { x: -12, z: 86, fx: .28, fz: -.96 },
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

// Solid things you slide along. `gate` boxes count only while that gate is shut.
const wall = (x0, x1, z0, z1) => ({ box: true, x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 });
export const COLLIDERS = [
  wall(-17, -2.1, .9, 2.7), wall(2.1, 17, .9, 2.7),           // front wall
  wall(-4.2, -2.1, .9, 3.15), wall(2.1, 4.2, .9, 3.15),       // its gate piers, towers and buttresses
  wall(-7.3, -4.2, .9, 3.5), wall(4.2, 7.3, .9, 3.5),
  ...[-15.4, -10.2, 9.6, 15.9].map(x => wall(x - .6, x + .6, 2.6, 3.4)),
  wall(-4.9, -3.45, -11.9, -10.1), wall(3.45, 4.9, -11.9, -10.1),   // stumps beside the court gate
  wall(-4.7, -2.5, -37.3, -34.65), wall(2.5, 4.7, -37.3, -34.65),   // piers of the far gate
  { ...wall(-2.1, 2.1, 1.3, 2.3), gate: 'front' },
  { ...wall(-3.4, 3.4, -11.6, -10.8), gate: 'court' },
  { ...wall(-2.6, 2.6, -36.6, -35.4), gate: 'far' },
  { x: 8, z: 20, r: .85, name: 'source' },
  { x: 8, z: 11.5, r: .62, name: 'mirrorA' },
  { x: 0, z: 11.5, r: .62, name: 'mirrorB' },
  { x: 0, z: -4.6, r: .75, name: 'chest' },
  { x: -7, z: -16.6, r: .8, name: 'pillar' }, { x: 7, z: -16.6, r: .8, name: 'pillar' },
  { x: -7, z: -29.4, r: .8, name: 'pillar' }, { x: 7, z: -29.4, r: .8, name: 'pillar' },
  { x: 11.2, z: -24.4, r: .75, name: 'drum' },
  // Heaps of rubble, knee high: they stop feet, not blades or eyes.
  ...[[-9.9, -17.7, .7], [10.2, -19.8, .5], [10.1, -27.1, .8], [-10.4, -26.3, .6], [-8.2, 5.3, .8], [9.2, 5.8, .9], [-13.9, 4.6, .9], [-3.9, -8.8, .45], [4, -1.6, .4]]
    .map(([x, z, r]) => ({ x, z, r, name: 'rubble', low: true })),
  // Meadow: standing stones, boulders and tree trunks.
  { x: -18, z: 72, r: 1.5, name: 'boulder' }, { x: 13.5, z: 63, r: 1.2, name: 'boulder' },
  { x: -7.5, z: 50, r: 1, name: 'menhir' }, { x: -12, z: 46.5, r: 1.1, name: 'menhir' }, { x: 15, z: 33, r: 1.5, name: 'boulder' },
  { x: -10.5, z: 17, r: 1, name: 'menhir' },
  { x: -21, z: 59, r: .55, name: 'tree' }, { x: 17, z: 51, r: .6, name: 'tree' }, { x: -13.5, z: 31, r: .6, name: 'tree' },
  { x: 2.5, z: 79, r: .5, name: 'tree' }, { x: 21, z: 44, r: .5, name: 'tree' }, { x: -15, z: 24, r: .5, name: 'tree' }
];

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const circle = (x, z, cx, cz, r) => Math.hypot(x - cx, z - cz) - r;
const box = (x, z, x0, x1, z0, z1) => {
  const dx = Math.max(x0 - x, x - x1), dz = Math.max(z0 - z, z - z1);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
};

function hash(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0;
  n = Math.imul(n ^ n >>> 13, 1274126177);
  return ((n ^ n >>> 16) >>> 0) / 4294967296;
}
export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return mix(mix(hash(ix, iz), hash(ix + 1, iz), u), mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}
export const fbm = (x, z) => noise(x, z) * .55 + noise(x * 2.1 + 7, z * 2.1 - 3) * .29 + noise(x * 4.3 - 11, z * 4.3 + 5) * .16;

const meadow = (x, z) => smin(smin(circle(x, z, -9, 78, 18), circle(x, z, 1, 54, 24), 12), circle(x, z, 0, 21, 19.5), 12);

/** Below zero where you may stand. Distance to the edge, close to metric near it. */
export function walk(x, z) {
  return Math.min(
    Math.max(meadow(x, z), 1.2 - z),
    box(x, z, -4.6, 4.6, -10.6, 3),
    box(x, z, -3.2, 3.2, -13, -9),
    circle(x, z, COURT.x, COURT.z, COURT.r),
    box(x, z, -2.5, 2.5, -41, -34),
    circle(x, z, 0, -44, 7)
  );
}

/** Below zero on the raised land, above zero on the cliff, the beach and in the sea. */
export function land(x, z) {
  const wobble = (fbm(x * .11 + 3, z * .11) - .5) * 5;
  const front = meadow(x, z) - 2.4;
  const back = smin(circle(x, z, 0, -17, 19), circle(x, z, 0, -44, 9.5), 10);
  return smin(front, back, 10) - Math.max(0, wobble + .6);
}

export function height(x, z) {
  const d = land(x, z);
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

export function pathDistance(x, z) {
  let best = Infinity;
  for (let i = 1; i < PATH.length; i++) {
    const [ax, az] = PATH[i - 1], [bx, bz] = PATH[i], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

const solid = (c, gates) => !c.gate || !gates || gates[c.gate] !== 'open';

/** Pushes a disc out of everything solid and back onto the land. Changes and returns `p`; `p.hit` says if it touched. */
export function settle(p, radius, gates, extra) {
  p.hit = false;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const list of extra ? [COLLIDERS, extra] : [COLLIDERS]) for (const c of list) {
      if (!solid(c, gates)) continue;
      if (c.box) {
        const dx = p.x - c.x, dz = p.z - c.z;
        const qx = clamp(dx, -c.hx, c.hx), qz = clamp(dz, -c.hz, c.hz);
        let nx = dx - qx, nz = dz - qz, gap = Math.hypot(nx, nz);
        if (gap >= radius) continue;
        if (gap > 1e-9) {
          p.x = c.x + qx + nx / gap * radius;
          p.z = c.z + qz + nz / gap * radius;
        } else if (c.hx - Math.abs(dx) < c.hz - Math.abs(dz)) p.x = c.x + (dx < 0 ? -1 : 1) * (c.hx + radius);
        else p.z = c.z + (dz < 0 ? -1 : 1) * (c.hz + radius);
      } else {
        const dx = p.x - c.x, dz = p.z - c.z, gap = Math.hypot(dx, dz), need = c.r + radius;
        if (gap >= need) continue;
        p.x = c.x + (gap > 1e-9 ? dx / gap : 1) * need;
        p.z = c.z + (gap > 1e-9 ? dz / gap : 0) * need;
      }
      p.hit = moved = true;
    }
    const d = walk(p.x, p.z) + radius;
    if (d > 1e-6) {
      const e = .01;
      const gx = walk(p.x + e, p.z) - walk(p.x - e, p.z), gz = walk(p.x, p.z + e) - walk(p.x, p.z - e);
      const g = Math.hypot(gx, gz) || 1;
      p.x -= gx / g * d;
      p.z -= gz / g * d;
      p.hit = moved = true;
    }
    if (!moved) break;
  }
  return p;
}

/** Moves a disc by (dx, dz) in small steps, sliding along what it meets. */
export function slide(p, dx, dz, radius, gates, extra) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .12));
  let hit = false;
  for (let i = 0; i < steps; i++) {
    p.x += dx / steps;
    p.z += dz / steps;
    settle(p, radius, gates, extra);
    hit ||= p.hit;
  }
  p.hit = hit;
  return p;
}

/** Distance along a ray to the first solid thing, up to `far`. `skip` names colliders to ignore. */
export function raycast(x, z, dx, dz, far, gates, skip = []) {
  let best = far;
  for (const c of COLLIDERS) {
    if (c.low || !solid(c, gates) || skip.includes(c.name)) continue;
    if (c.box) {
      let t0 = -Infinity, t1 = Infinity;
      for (const [o, d, h] of [[x - c.x, dx, c.hx], [z - c.z, dz, c.hz]]) {
        if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) t0 = Infinity; continue; }
        const a = (-h - o) / d, b = (h - o) / d;
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t1 > 0) best = Math.min(best, Math.max(0, t0));
    } else {
      const ox = x - c.x, oz = z - c.z, b = ox * dx + oz * dz, q = ox * ox + oz * oz - c.r * c.r, disc = b * b - q;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0) best = Math.min(best, t);
      else if (q < 0) best = 0;
    }
  }
  return best;
}
