import { box, circle, clamp, makeGround } from '../../geometry.js';

export const SEA = -6;
export const SPOTS = {
  start: { x: 0, z: 4 },
  fight: { x: 0, z: -135 },
  terraceStart: { x: 9, z: -135 },
  terraceEnd: { x: 41, z: -135 },
  doorCourt: { x: 52, z: -139 },
  door: { x: 52, z: -153 },
  shades: [{ x: 0, z: -140 }, { x: -5.5, z: -138 }, { x: 5.5, z: -138 }],
  shadow: { x: 52, z: -146 },
  fires: [14, 20, 26, 32].map(x => ({ x, z: -135 })),
  sea: { x: 68, z: -116 }
};

export const STAIRS = { south: -56, lip: -97, north: -99.2 };
const { south, lip, north } = STAIRS;
const { fight, terraceStart, terraceEnd, doorCourt, door } = SPOTS;
const courtRadius = 10, doorRadius = 12;

function height(x, z) {
  if (z > -46) return 13 * clamp((-10 - z) / 36, 0, 1);
  if (z > -92) return 13 + 13 * clamp((south - z) / 36, 0, 1);
  if (z > -124) return 26 + 6 * clamp((-108 - z) / 16, 0, 1);
  return 32 + 1.5 * clamp((x - terraceStart.x) / (terraceEnd.x - terraceStart.x), 0, 1);
}

function walk(x, z) {
  return Math.min(
    box(x, z, -5.5, 5.5, -10, 10),
    box(x, z, -3.6, 3.6, -48, -8),
    box(x, z, -4.6, 4.6, south, -46),
    box(x, z, -3.6, 3.6, -94, south + 2),
    box(x, z, -4.2, 4.2, -108, -92),
    box(x, z, -3.6, 3.6, -128, -106),
    circle(x, z, fight.x, fight.z, courtRadius),
    box(x, z, terraceStart.x - 2, terraceEnd.x + 4, terraceStart.z - 3.2, terraceStart.z + 3.2),
    circle(x, z, doorCourt.x, doorCourt.z, doorRadius),
    box(x, z, door.x - 2.5, door.x + 2.5, door.z, -148)
  );
}

function hole(x, z, run) {
  if (z < lip && z > north) return Math.abs(x) <= 4.2;
  return z > run.story.crumble && z < south && Math.abs(x) <= (z <= -92 ? 4.2 : 3.6);
}

const colliders = [
  { name: 'court', gate: 'court', box: true, x: 9.6, z: terraceStart.z, hx: .4, hz: 3.6 },
  { name: 'smoke', gate: 'smoke', box: true, x: 39.6, z: terraceStart.z, hx: .4, hz: 3.6 },
  { name: 'front', box: true, x: door.x, z: door.z - 1, hx: 12, hz: 1 }
];

export const ground = { height, walk, hole, colliders, ...makeGround({ walk, colliders }) };

const diagonal = Math.SQRT1_2;
const starts = {
  climb: { ...SPOTS.start, fx: 0, fz: -1 },
  fight: { x: 0, z: -126, fx: 0, fz: -1 },
  terrace: { x: 7, z: -135, fx: 1, fz: 0 },
  shadow: { x: 43.5, z: -136.5, fx: 1, fz: 0 },
  fall: { x: 54, z: -134, fx: diagonal, fz: diagonal }
};

export const start = step => starts[step];
