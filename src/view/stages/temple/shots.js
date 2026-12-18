// Short shots, each a function of the run's beat and its ticks, so a restored or replayed run frames the same.
// They lean the camera; until the last blow the player's own hand still steers the hero.
import * as THREE from 'three';
import { clamp, smoothstep } from '../../../geometry.js';
import { SPOTS } from '../../../levels/temple/land.js';
import { ISLAND } from './layout.js';

const TEMPLE = new THREE.Vector3(30, 44, -140);          // between the near towers and the dome, seen from the stairs
const OPENING_RISE = Math.tan(5 * Math.PI / 180);
const THROW = { x: 0, z: 1 };                             // the way of the throw, from the edge to the sea
const swell = (t, a, b, c, d) => smoothstep(a, b, t) * (1 - smoothstep(c, d, t));
const ease = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-rate * dt));
// The hand wins: a shot that looks far off the way the player steers gives way, so forward stays forward on screen.
const agrees = (eye, at, to) => {
  const dx = to.x - at.x, dz = to.z - at.z, d = Math.hypot(dx, dz) || 1;
  return smoothstep(.35, .8, (dx * Math.sin(eye.yaw) + dz * Math.cos(eye.yaw)) / d);
};

export function makeShots() {
  const at = new THREE.Vector3(), to = new THREE.Vector3();
  let on = 0;
  let last = null;
  /** Sets eye.shot from the run. `hero` is the drawn position of the hero. */
  function shot(run, eye, hero, real, calm) {
    const rig = eye.shot;
    const { stepName: step, stepTick: t, story } = run;
    let want = 0, lens = 48;
    if (step === 'climb' && run.tick < 200) {
      // The first breath: low behind the hero, the stairs going up and the lit temple over them.
      // A tall screen keeps the hero in the picture: the eye looks more up the stairs and less towards the temple.
      const tall = typeof innerWidth === 'number' && innerWidth < innerHeight;
      want = 1 - smoothstep(110, 200, run.tick);
      at.set(hero.x + (tall ? .5 : 1.4), hero.y + 1.5, hero.z + (tall ? 7.5 : 6));
      to.set(TEMPLE.x * (tall ? .12 : .35), 0, TEMPLE.z * .5 + hero.z * .5);
      // Aim only a little above level: the hero stays in the lower third and the temple stands in the top of the
      // picture. Aimed at the temple itself, the eye lost the hero under the bottom edge.
      to.y = at.y + Math.hypot(to.x - at.x, to.z - at.z) * OPENING_RISE;
      lens = tall ? 58 : 44;
    } else if (step === 'terrace' && (story.fireTick === null || run.tick - story.fireTick > 170)) {
      // Between the fires the eye drifts a little toward the island below; the hand still wins.
      want = .28;
      const dx = 215 - hero.x, dz = -100 - hero.z, d = Math.hypot(dx, dz);
      at.set(hero.x - dx / d * 7, hero.y + 3.2, hero.z - dz / d * 7);
      to.set(hero.x + dx / d * 18, hero.y - 2.5, hero.z + dz / d * 18);
      lens = 46;
    } else if (step === 'terrace' && story.fireTick !== null) {
      // A fire dies: the eye turns to it for a moment, from over the hero's shoulder.
      const since = run.tick - story.fireTick, index = Math.max(0, story.fires.lastIndexOf(0));
      const [fx, fz] = ISLAND[index];
      want = .45 * swell(since, 0, 30, 110, 170);
      // Look a short way towards it, so the turn stays small and the hero stays in the picture.
      const dx = fx - hero.x, dz = fz - hero.z, d = Math.hypot(dx, dz);
      at.set(hero.x - dx / d * 4, hero.y + 2.6, hero.z - dz / d * 4);
      to.set(hero.x + dx / d * 14, hero.y - 1, hero.z + dz / d * 14);
      lens = 40;
    } else if (step === 'shadow') {
      const shadow = run.enemies.find(e => e.type === 'shadow');
      if (shadow?.state === 'wake') {
        // It rises: low and back, the hood filling the top of the picture.
        const k = clamp(shadow.stateTick / shadow.stateTicks, 0, 1);
        want = .9 * swell(k, 0, .12, .85, 1);
        at.set(hero.x + (hero.x - shadow.x) * .35, hero.y + 1.0, hero.z + (hero.z - shadow.z) * .35 + 1.5);
        to.set(shadow.x, hero.y + 2 + 4.5 * smoothstep(.1, .8, k), shadow.z);
        lens = 42;
      } else if (shadow && shadow.move === 'last' && (shadow.state === 'tell' || shadow.state === 'strike')) {
        // The last blow, slowly: low behind the hero's shoulder, both of them in the picture.
        want = .85;
        const sx = shadow.x - hero.x, sz = shadow.z - hero.z, d = Math.hypot(sx, sz) || 1;
        at.set(hero.x - sz / d * 2.6 - sx / d * 5, hero.y + 1.6, hero.z + sx / d * 2.6 - sz / d * 5);
        to.set((hero.x + shadow.x) / 2, hero.y + 2.6, (hero.z + shadow.z) / 2);
        lens = 38;
      }
    } else if (step === 'fall') {
      // Thrown over the edge: first close over the rim, the hero large against the sea far below; then from out over
      // the water the eye sees him fall, and the temple's lights die above him.
      // A cut, not a move, between the two: a camera sliding past under him would lose him.
      const wide = t > 170 ? 1 : 0, near = smoothstep(300, 430, t);
      want = 1;
      const from = story.from ?? hero, dx = SPOTS.sea.x - from.x, dz = SPOTS.sea.z - from.z, d = Math.hypot(dx, dz) || 1;
      THROW.x = dx / d;
      THROW.z = dz / d;
      if (!wide) {
        // Close beside him as he goes over: the eye rides along at his side, looking down past him to the sea, so he
        // fills the picture and the Shadow stays behind the eye.
        // A tall screen is narrow: the eye stands further off and opens up. Reduced motion keeps the eye where the
        // throw began and only turns it.
        const tall = typeof innerWidth === 'number' && innerWidth < innerHeight, back = tall ? 4.4 : 2.4, side = tall ? 3.6 : 2.3;
        const ride = calm ? from : hero, rideY = calm ? (from.y ?? hero.y) : hero.y;
        at.set(ride.x - THROW.x * back + THROW.z * side, rideY + 1.5, ride.z - THROW.z * back - THROW.x * side);
        // At first he rises with the blow: the eye looks level with him, then down past him as he drops.
        to.set(hero.x + THROW.x * 1.5, hero.y - .9 * smoothstep(20, 90, t), hero.z + THROW.z * 1.5);
        lens = tall ? 64 : 50;
      } else {
        at.set(84 - near * 6, 7 - near * 9, -100 + near * 6);
        const lean = .12 * (1 - near);
        to.set(hero.x + (52 - hero.x) * lean, hero.y + (52 - hero.y) * lean, hero.z + (-160 - hero.z) * lean);
        // Narrow, so the small falling figure still reads against the cliff and the sky.
        lens = 26 + near * 10;
      }
      if (calm) {
        // Reduced motion: one still picture from out over the water, looking back at the temple: the throw, the splash
        // and both towers' lights stand one above the other, so a tall phone screen holds them too.
        at.set(60, 36, -60);
        to.set(55, 12, -140);
        lens = 76;
      }
    }
    if (step !== 'fall') want *= agrees(eye, at, to);
    // A run shown afresh (load, retry, restore) starts where its beat is, not where the last one left the eye.
    if (run !== last) { last = run; on = want; }
    // Giving way is quick, so a turn of the hand shows at once; leaning in is slow.
    on = calm ? (step === 'fall' ? 1 : want > .3 ? Math.min(want, .85) : 0) : ease(on, want, want < on ? 12 : 3.2, real);
    rig.on = on;
    if (on < .001) return;
    rig.at.copy(at);
    rig.to.copy(to);
    rig.lens = lens;
    rig.free = true;
  }
  // A run shown afresh (load, retry, restore) starts where its beat is.
  shot.reset = () => { last = null; };
  return shot;
}
