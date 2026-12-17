import { ground } from '../../../levels/temple/land.js';
import { smoothstep } from '../../../geometry.js';

const RAD = Math.PI / 180, FLAT = 17 * RAD, CLIMB = 4 * RAD;
// On the stairs the eye looks up them, to where the temple is; on the flat it looks down at the fight.
const stairs = z => smoothstep(-6, -14, z) * smoothstep(-128, -120, z);
// Coming up to the hole the eye rises a little, so the broken edge and the drop show before the jump.
const HOLE = 30 * Math.PI / 180;
const nearHole = z => smoothstep(-78, -88, z) * smoothstep(-101, -97.5, z);

const frame = { wide: 0, foe: null };
const fighting = run => run.stepName === 'fight' || run.stepName === 'shadow';

export const camera = {
  pitch: FLAT, length: 7.8, lens: 48, portrait: { length: 10.5, lens: 56 },
  frame(run) {
    this.pitch = FLAT + (CLIMB - FLAT) * stairs(run.hero.z) + (HOLE - CLIMB) * nearHole(run.hero.z);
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
