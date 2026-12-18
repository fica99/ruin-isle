import { seeded } from '../../cards.js';
import { PLACES, raycast } from './land.js';

const sockets = [
  { name: 'A', ...PLACES.mirrorA, r: .3 },
  { name: 'B', ...PLACES.mirrorB, r: .3 },
  { name: 'eye', ...PLACES.eye, r: .55 }
];
const skip = ['source', 'mirrorA', 'mirrorB'];
const starts = [];
for (let a = 0; a <= 5; a++) for (let b = 0; b <= 5 - a; b++) {
  if (a + b >= 2) starts.push({ A: 7 - a, B: (11 - b) % 8 });
}

export function initialMirrors(seed, firstVisit) {
  const index = Math.floor(seeded(seed, 0x6b735abc)() * starts.length);
  return firstVisit ? { A: 6, B: 1 } : { ...starts[index] };
}

export function trace(orients, gates) {
  let { x, z, dx, dz } = PLACES.source;
  const points = [{ x, z }], fed = { A: false, B: false, eye: false };
  let previous;
  for (let bounce = 0; bounce <= 2; bounce++) {
    let distance = raycast(x, z, dx, dz, 35, gates, skip), socket;
    for (const candidate of sockets) {
      if (candidate === previous) continue;
      const ox = candidate.x - x, oz = candidate.z - z;
      const along = ox * dx + oz * dz, across = ox * dz - oz * dx;
      if (along <= 0 || Math.abs(across) > candidate.r) continue;
      const entry = along - Math.sqrt(candidate.r ** 2 - across ** 2);
      if (entry <= 1e-8 || entry >= distance) continue;
      distance = entry;
      socket = candidate;
    }
    if (!socket) {
      points.push({ x: x + dx * distance, z: z + dz * distance });
      break;
    }
    const repeated = fed[socket.name];
    fed[socket.name] = true;
    x = socket.x;
    z = socket.z;
    points.push({ x, z });
    if (repeated || socket.name === 'eye' || bounce === 2) break;
    const angle = orients[socket.name] * Math.PI / 4;
    const nx = Math.sin(angle), nz = Math.cos(angle);
    const dot = dx * nx + dz * nz;
    if (dot >= -1e-8) break;
    dx -= 2 * dot * nx;
    dz -= 2 * dot * nz;
    previous = socket;
  }
  return { points, fed };
}
