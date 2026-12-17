import { ground } from '../../../levels/temple/land.js';

const frame = { wide: 0, foe: null };
const fighting = run => run.stepName === 'fight' || run.stepName === 'shadow';

export const camera = {
  pitch: 17 * Math.PI / 180, length: 7.8, lens: 48, portrait: { length: 10.5, lens: 56 },
  frame(run) {
    frame.wide = fighting(run) ? 1 : 0;
    frame.foe = run.stepName === 'shadow' ? run.enemies.find(e => e.type === 'shadow') ?? null : null;
    return frame;
  },
  // Nothing stands between the eye and the hero on the open stairs; walls come with the dressing.
  room: (x, z, dx, dz, far) => far,
  clip(pivot, direction, length) {
    const { x: dx, y: dy, z: dz } = direction;
    for (let s = .6; s < length; s += .45) {
      const px = pivot.x + dx * s, pz = pivot.z + dz * s, py = pivot.y + dy * s;
      if (ground.walk(px, pz) < 0 && py < ground.height(px, pz) + .42) return Math.max(2.4, s - .45);
    }
    return length;
  }
};
