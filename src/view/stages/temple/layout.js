// Where every stone of the kit in temple.glb stands. Pure: no three.js, so the test that compares picture and level reads it too.
// Numbers are those of src/levels/temple/land.js; the level is the law, the stones follow it.
import { SPOTS, STAIRS, ground } from '../../../levels/temple/land.js';

export const RISE = .18;
// [z from, z to, y from, y to, half width]
export const FLIGHTS = [[-10, -46, 0, 13, 3.6], [-56, -92, 13, 26, 3.6], [-108, -124, 26, 32, 3.6]];
// [x from, x to, z from, z to]: the parts paved with flagstones; their floor is the level's height
// The landing before the hole crumbles with the second flight; the terrace runs on into the door court.
export const FLOORS = [[-5.5, 5.5, -10, 10], [-4.6, 4.6, -56, -46], [-4.2, 4.2, -97, -92], [-4.2, 4.2, -108, -99.2],
  [-3.6, 3.6, -128, -124], [9, 45, -138.2, -131.8]];
// The metre of crumbling a point of the stairs belongs to (story.lost is indexed by it), or -1.
export const metreOf = z => z < STAIRS.south && z > STAIRS.lip ? Math.min(Math.floor(STAIRS.south - z), STAIRS.south - STAIRS.lip - 1) : -1;
// The island below and to the east, seen from the terrace: hills [x, z, height over the sea, radius]; tools/temple.py builds
// the same land. The first four hold the four fires: the meadow's ruin, a ridge, the temple hill, the shore.
export const HILLS = [[150, -112, 21, 46], [210, -152, 27, 50], [268, -82, 36, 38], [190, -50, 17, 56], [215, -100, 11, 110]];
export function islandHeight(x, z) {
  let h = -5;
  for (const [hx, hz, top, radius] of HILLS) h = Math.max(h, top * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / radius ** 2) - 5 + 5 * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (radius * 1.6) ** 2));
  return h;
}
// The four fires: [x, z, height of the fire's foot over the sea]
export const ISLAND = HILLS.slice(0, 4).map(([x, z], i) => { const fx = x + [8, -10, 12, 6][i]; return [fx, z, islandHeight(fx, z)]; });
const STONE = 1.2;
// The gates as the level has them (colliders of land.js), and how tall the court's slab stands when shut.
export const GATES = { court: { x: 9.6, z: -135, hx: .4, hz: 3.6, tall: 2.6 }, smoke: { x: 39.6, z: -135, hx: .4, hz: 3.6 } };                                   // width of a step stone

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One stone: which piece, where its origin stands, its size factors and turn. `metre` only for the stones that crumble. */
const stone = (piece, x, y, z, sx = 1, sy = 1, sz = 1, yaw = 0, tilt = 0) => ({ piece, x, y, z, sx, sy, sz, yaw, tilt });

/** The treads: their tops lie on the level's slope at the middle of each tread, so feet are never more than half a rise off. */
export function treads() {
  const out = [];
  for (const [z0, z1, y0, y1, half] of FLIGHTS) {
    const count = Math.round((y1 - y0) / RISE), depth = (z1 - z0) / count;
    for (let i = 0; i < count; i++) out.push({ z: z0 + depth * (i + .5), y: y0 + (y1 - y0) * (i + .5) / count, depth: Math.abs(depth), half, crumbles: z0 === STAIRS.south });
  }
  return out;
}

export function layout() {
  const r = random(1947), steps = [], crumbling = [], flags = [], walls = [], copes = [], rocks = [], braziers = [], posts = [];
  const pick = n => Math.floor(r() * n);
  treads().forEach((t, row) => {
    // Joints break from one step to the next, as a mason lays them: every other row starts with a half stone.
    const n = Math.round(t.half * 2 / STONE), w = t.half * 2 / n, cuts = [-t.half];
    for (let k = 1; k < n + row % 2; k++) cuts.push(-t.half + w * (k - (row % 2) * .5));
    cuts.push(t.half);
    for (let k = 0; k < cuts.length - 1; k++) {
      const a = cuts[k], b = cuts[k + 1];
      const s = stone(`k_step${pick(3)}`, (a + b) / 2 + (r() - .5) * .03, t.y - r() * .015, t.z + (r() - .5) * .02,
        (b - a) / STONE * (1 + r() * .01), 1, t.depth / .5 * 1.01, (r() - .5) * .02);
      if (t.crumbles) crumbling.push({ ...s, metre: metreOf(t.z) });
      else steps.push(s);
    }
  });
  for (const [x0, x1, z0, z1] of FLOORS) {
    const nx = Math.round(x1 - x0), nz = Math.round(z1 - z0), w = (x1 - x0) / nx, d = (z1 - z0) / nz;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const x = x0 + w * (i + .5), z = z0 + d * (k + .5), s = stone(`k_flag${pick(3)}`, x, ground.height(x, z) - r() * .02, z, w * 1.005, 1, d * 1.005, (r() - .5) * .02);
      if (Math.hypot(x - SPOTS.doorCourt.x, z - SPOTS.doorCourt.z) < 11.2) continue;   // wholly in the door court, which has its own rings
      if (metreOf(z) >= 0) crumbling.push({ ...s, metre: metreOf(z) });
      else flags.push(s);
    }
  }
  // Cheeks along both sides of each flight and landing: two courses that follow the slope, a coping on top.
  const LANDINGS = [[10, -10, 0, 0, 5.5], [-46, -56, 13, 13, 4.6], [-92, -97, 26, 26, 4.2], [-99.2, -108, 26, 26, 4.2], [-124, -128, 32, 32, 3.6]];
  for (const [z0, z1, y0, y1, half] of [...FLIGHTS, ...LANDINGS]) {
    const length = Math.abs(z1 - z0), slope = (y1 - y0) / length, n = Math.round(length / 1.1), tilt = Math.atan(slope);
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const z = z0 - length * (i + .5) / n, y = y0 + slope * (z0 - z), x = side * (half + .5);
        const along = length / n / .9 * 1.02;
        walls.push(stone(`k_wall${pick(3)}`, x + (r() - .5) * .05, y - 1.15, z, .8 + r() * .05, 1, along, (r() - .5) * .03));
        walls.push(stone(`k_wall${pick(3)}`, x + (r() - .5) * .05, y - .55, z, .8 + r() * .05, .95 + r() * .1, along, (r() - .5) * .03));
        copes.push(stone('k_cope', x, y + .12, z, .82, 1, along * .9 / 1.1, 0, tilt));
      }
    }
  }
  // The mountain the stairs are cut into, in three scales: rubble at the wall's foot, boulders, and great masses behind.
  for (const [z0, z1, y0, y1, half] of FLIGHTS) {
    const length = Math.abs(z1 - z0), last = z1 === -124;
    const at = t => [z0 - length * t, y0 + (y1 - y0) * t];
    for (const side of [-1, 1]) {
      for (let t = r() * .05; t < 1; t += 2.4 / length) {
        const [z, y] = at(t), size = .35 + r() * .4;
        rocks.push(stone(`k_rock${pick(3)}`, side * (half + .95 + r() * .5), y - .5 + r() * .2, z, size * 1.3, size, size * 1.2, r() * 6.3));
      }
      for (let t = r() * .1; t < 1; t += 7.5 / length) {
        const [z, y] = at(t), size = 2.6 + r() * 1.8;
        rocks.push(stone(`k_rock${pick(3)}`, side * (half + 2 + size + r()), y - size * .55, z, size * 1.3, size * .9, size * 1.2, r() * 6.3));
      }
      // The last flight stands free on its east side: the eye must see past it to the sea from the terrace.
      if (last && side > 0) continue;
      for (let t = r() * .2; t < 1; t += 15 / length) {
        const [z, y] = at(t), size = 6 + r() * 4;
        rocks.push(stone(`k_rock${pick(3)}`, side * (half + 9 + size * 1.2), y - 5 + size * (side > 0 ? .25 : .55), z, size * 1.4, size * (side > 0 ? .9 : 1.4), size * 1.3, r() * 6.3));
      }
    }
  }
  // Cliffs from the high floors down into the sea, along every edge that has no wall.
  const cliff = (x, z, top, out) => {
    for (let y = top - 3, k = 0; y > -10; k++) {
      const size = 5 + r() * 3 + k * 1.5;
      rocks.push(stone(`k_rock${pick(3)}`, x + out[0] * (k * 1.2 + r()), y - size * .5, z + out[1] * (k * 1.2 + r()), size * 1.1, size * .9, size, r() * 6.3));
      y -= size * 1.3;
    }
  };
  for (let a = 0; a < 6.28; a += .5) {
    if (Math.sin(a) > .55 || Math.cos(a) > .8) continue;         // where the terrace leaves and the stairs come in
    cliff(SPOTS.fight.x + Math.sin(a) * 10.5, SPOTS.fight.z + Math.cos(a) * 10.5, 32, [Math.sin(a), Math.cos(a)]);
  }
  for (let a = 0; a < 6.28; a += .45) {
    if (Math.sin(a) < -.6 || Math.cos(a) < -.75) continue;
    cliff(SPOTS.doorCourt.x + Math.sin(a) * 12.5, SPOTS.doorCourt.z + Math.cos(a) * 12.5, 33.5, [Math.sin(a), Math.cos(a)]);
  }
  for (let x = 12; x < 41; x += 5) cliff(x, -131, ground.height(x, -135), [0, 1]);
  for (let x = 12; x < 38; x += 5) rocks.push(stone(`k_rock${pick(3)}`, x, 34 + r() * 2, -144.5 - r() * 2, 3.2, 4.5 + r() * 2.5, 3.2, r() * 6.3));
  // Braziers on the landings and round the courts.
  // They stand on the cheeks and rims, never where the level lets you walk.
  const rim = (c, radius, a) => [c.x + Math.sin(a) * radius, c.z + Math.cos(a) * radius];
  const spots = [[-5.1, -47.5], [5.1, -47.5], [-4.75, -93.2], [4.75, -93.2], [-4.1, -125.4], [4.1, -125.4],
    rim(SPOTS.fight, 10.4, -2.2), rim(SPOTS.fight, 10.4, 2.6), rim(SPOTS.doorCourt, 12.4, -.9), rim(SPOTS.doorCourt, 12.4, 2.2),
    rim(SPOTS.doorCourt, 12.4, -2.75), rim(SPOTS.doorCourt, 12.4, 2.75)];
  for (const [x, z] of spots) {
    const y = ground.height(x, z);
    braziers.push(stone('k_brazier', x, y, z, 1, 1, 1, r() * 6.3));
  }
  // The terrace's open parapet over the sea, and its rail.
  const { terraceStart: a, terraceEnd: b } = SPOTS;
  // A low parapet of cut stone, one course and a coping, with an opening every few stones to look down through.
  const rail = Math.atan(1.5 / (b.x - a.x));
  for (let x = a.x + .6, k = 0; x <= b.x + 3.4; x += 1.1, k++) {
    if (k % 5 === 4 || Math.hypot(x - SPOTS.doorCourt.x, a.z + 3.55 - SPOTS.doorCourt.z) < 12.6) continue;
    const y = ground.height(x, a.z);
    walls.push(stone(`k_wall${pick(3)}`, x, y - .02, a.z + 3.55, .98 + r() * .04, .9 + r() * .15, .55, (r() - .5) * .04));
    copes.push({ ...stone('k_cope', x, y + .56, a.z + 3.55, .86, .8, .52, 0), roll: rail });
  }
  return { steps, crumbling, flags, walls, copes, rocks, braziers, posts };
}
