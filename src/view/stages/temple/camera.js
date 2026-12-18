import { ground } from '../../../levels/temple/land.js';
import { smoothstep } from '../../../geometry.js';

const RAD = Math.PI / 180, FLAT = 17 * RAD, CLIMB = 4 * RAD;
// On the stairs the eye looks up them, to where the temple is; on the flat it looks down at the fight.
const stairs = z => smoothstep(-6, -14, z) * smoothstep(-128, -120, z);
// Coming up to the hole the eye rises a little, so the broken edge and the drop show before the jump.
const HOLE = 30 * Math.PI / 180;
const nearHole = z => smoothstep(-78, -88, z) * smoothstep(-101, -97.5, z);

// Depth of the temple's face as tools/temple.py builds it, with .3 m to spare: buttresses and their caps stand out to
// z -150.6 beyond 5.6 m from the door's axis, the plinth and the door's frames to -151.7 nearer it.
const FACE = { x0: 34, x1: 70, top: 33.5 + 17 };
const faceZ = x => Math.abs(x - 52) > 5.5 ? -150.3 : -151.4;
// The threshold (walkable to z -153) is the one way in, and it ends at the door.
const inFront = (x, z, y) => z < faceZ(x) && x > FACE.x0 && x < FACE.x1 && y < FACE.top && !(z > -153.1 && Math.abs(x - 52) < 2.5 && y < 33.5 + 7.5);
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
  // The temple's face is the one wall the eye can back into: its plinth and buttresses stand out to z -150.6, it rises
  // 16 m over the door court, and the open door leads into a dark it must not enter either.
  room(x, z, dx, dz, far) {
    for (let s = .3; s < far + .3; s += .3) if (inFront(x + dx * Math.min(s, far), z + dz * Math.min(s, far), 0)) return Math.min(s, far);
    return far;
  },
  clip(pivot, direction, length) {
    const { x: dx, y: dy, z: dz } = direction;
    for (let step = .6; step < length + .45; step += .45) {
      const s = Math.min(step, length), px = pivot.x + dx * s, pz = pivot.z + dz * s, py = pivot.y + dy * s;
      if (ground.walk(px, pz) < 0 && py < ground.height(px, pz) + .42) return Math.max(2.4, s - .45);
      // Against the temple's face nothing may hold the eye out: it stops short of the stone, however close that is.
      if (inFront(px, pz, py)) return Math.max(.3, s - .45);
    }
    return length;
  }
};
