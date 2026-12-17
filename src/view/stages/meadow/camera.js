import { COURT, height, raycast } from './land.js';

const LOW = ['pillar', 'tree', 'menhir', 'mirrorA', 'mirrorB', 'source', 'chest', 'boulder'];       // the eye may pass these
const liveWarden = e => e.type === 'warden' && e.state !== 'dead';

const seen = { front: 'shut', court: 'open', far: 'shut' }; // The low court gate fades instead.
function room(x, z, dx, dz, far, run) {
  seen.front = run.gates.front;
  seen.far = run.gates.far;
  return raycast(x, z, dx, dz, far, seen, LOW);
}

const frame = { wide: 0, foe: null };
export const camera = {
  pitch: 19 * Math.PI / 180, length: 7.4, lens: 48, portrait: { length: 10, lens: 56 },
  frame(run) {
    frame.wide = run.stepName === 'court' || run.stepName === 'warden' ? 1 : 0;
    frame.foe = run.stepName === 'warden' ? run.enemies.find(liveWarden) ?? null : null;
    return frame;
  },
  room,
  clip(pivot, direction, length, run) {
    const { x: dx, y: dy, z: dz } = direction;
    // Walk out from the hero: the first place where the ground or a wall is in the way is the limit.
    let limit = length;
    const flat = Math.hypot(dx, dz) || 1e-6;
    const wall = room(pivot.x, pivot.z, dx / flat, dz / flat, length * flat + .4, run) / flat;
    if (wall < limit && pivot.y + dy * wall < 7.2) limit = Math.max(2.4, wall - .35);
    for (let s = .6; s < limit; s += .45) {
      const px = pivot.x + dx * s, pz = pivot.z + dz * s, py = pivot.y + dy * s;
      if (py < height(px, pz) + .42) { limit = Math.max(2.4, s - .45); break; }
      // The front wall is thick: from inside, only the mouth of its arch lets the eye through.
      if (pivot.z < .3 && pz > .2 && pz < 3.4 && py < 8 && (Math.abs(px) > 1.5 || py > 5.4)) { limit = Math.max(2.4, s - .3); break; }
      if (pivot.z < -9.5 && !(Math.abs(px) < 3.3 && pz > -14) && Math.hypot(px - COURT.x, pz - COURT.z) > 12.7 && Math.hypot(pivot.x, pivot.z + 23) < 13.2 && py < 6.4) { limit = Math.max(2.4, s - .3); break; }
    }
    return Math.min(length, limit);
  }
};
