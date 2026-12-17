// Follows the hero from behind. Your hand wins over its own swing; walls and ground push it in, it eases back out.
import * as THREE from 'three';
import { clamp, smoothstep } from './geometry.js';
import { COURT, height, raycast } from './levels/meadow/land.js';

const ease = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-rate * dt));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const RAD = Math.PI / 180;
const LOW = ['pillar', 'tree', 'menhir', 'mirrorA', 'mirrorB', 'source', 'chest', 'boulder'];       // the eye may pass these

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 1400);
  const pivot = new THREE.Vector3(), look = new THREE.Vector3(), offset = new THREE.Vector3(), shake = new THREE.Vector3();
  let yaw = 0, pitch = 20 * RAD, hand = 0, length = 7.5, free = 7.5, court = 0, trauma = 0, clock = 0, push = 0, foe = 0, squeeze = 0;
  const shot = { on: 0, at: new THREE.Vector3(), to: new THREE.Vector3(), lens: 48 };
  let portrait = false;
  return {
    camera, shot,
    /** Direction the picture looks at on the ground: forward is (sin, cos) of it. */
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    resize(w, h) {
      camera.aspect = w / h;
      portrait = w < h;
      camera.updateProjectionMatrix();
    },
    reset(hero) {
      yaw = Math.atan2(hero.fx, hero.fz);
      pitch = 19 * RAD;
      hand = 0;
      pivot.set(hero.x, height(hero.x, hero.z) + 1.35, hero.z);
      court = foe = squeeze = 0;
      shot.on = 0;
    },
    turn(dx, dy) {
      if (!dx && !dy) return;
      yaw = wrap(yaw - dx);
      pitch = clamp(pitch + dy, -6 * RAD, 62 * RAD);
      hand = 2;
    },
    shake(amount) { trauma = Math.min(1, trauma + amount); },
    kick(amount) { push = Math.max(push, amount); },
    update(run, x, y, z, dt, calm) {
      const h = run.hero, inCourt = run.stepName === 'court' || run.stepName === 'warden';
      clock += dt;
      hand = Math.max(0, hand - dt);
      const boss = run.stepName === 'warden' && run.enemies.find(e => e.type === 'warden' && e.state !== 'dead');
      court = ease(court, inCourt ? 1 : 0, 1.6, dt);
      foe = ease(foe, boss ? 1 : 0, 1.4, dt);
      pivot.x = ease(pivot.x, x + h.vx * .10, 11, dt);
      pivot.z = ease(pivot.z, z + h.vz * .10, 11, dt);
      pivot.y = ease(pivot.y, y + 1.35 + court * .1, 7, dt);
      if (!hand) {
        // Swings behind your run, most when you run across the picture, not at all when you run at it.
        const pace = Math.hypot(h.vx, h.vz);
        if (pace > 1 && h.state === 'move') {
          const side = wrap(Math.atan2(h.vx, h.vz) - yaw);
          yaw = wrap(yaw + Math.sin(side) * (Math.abs(side) > 2.5 ? .15 : 1) * dt * (inCourt ? .55 : .95) * Math.min(1, pace / 5.5));
        }
        if (boss && boss.state !== 'wake') {
          // Keeps the Warden in the picture, slowly, so that your own steps still lead.
          const side = wrap(Math.atan2(boss.x - x, boss.z - z) - yaw), off = Math.max(0, Math.abs(side) - .30);
          yaw = wrap(yaw + Math.sign(side) * Math.min(off, 1.2) * dt * 1.7);
        }
        pitch = ease(pitch, (19 + court * 13 - foe * 9) * RAD, .9, dt);
      }
      const want = 7.4 + court * 2.1 + foe * 1.5 + (portrait ? 2.6 : 0);
      length = ease(length, want, 2, dt);
      const seen = { ...run.gates, court: 'open' };            // the low gate of the court fades instead
      // With a wall at your back the camera climbs and looks down instead of creeping into your hood.
      const back = raycast(pivot.x, pivot.z, -Math.sin(yaw), -Math.cos(yaw), length + .4, seen, LOW) - .45;
      const climb = back < length * Math.cos(pitch) ? Math.acos(clamp(back / length, .60, 1)) : pitch;
      if (back < length * .75 && !hand && inCourt) {
        // Still tight: swing to the side where there is more room.
        const room = turn => raycast(pivot.x, pivot.z, -Math.sin(yaw + turn), -Math.cos(yaw + turn), length + .4, seen, LOW);
        yaw = wrap(yaw + Math.sign(room(.5) - room(-.5)) * (1 - back / (length * .75)) * 2.2 * dt);
      }
      squeeze = ease(squeeze, Math.max(0, climb - pitch), 5, dt);
      const high = pitch + squeeze;
      const cp = Math.cos(high), dx = -Math.sin(yaw) * cp, dy = Math.sin(high), dz = -Math.cos(yaw) * cp;
      // Walk out from the hero: the first place where the ground or a wall is in the way is the limit.
      let limit = length;
      const flat = Math.hypot(dx, dz) || 1e-6;
      const wall = raycast(pivot.x, pivot.z, dx / flat, dz / flat, length * flat + .4, seen, LOW) / flat;
      if (wall < limit && pivot.y + dy * wall < 7.2) limit = Math.max(2.4, wall - .35);
      for (let s = .6; s < limit; s += .45) {
        const px = pivot.x + dx * s, pz = pivot.z + dz * s, py = pivot.y + dy * s;
        if (py < height(px, pz) + .42) { limit = Math.max(2.4, s - .45); break; }
        // The front wall is thick: from inside, only the mouth of its arch lets the eye through.
        if (pivot.z < .3 && pz > .2 && pz < 3.4 && py < 8 && (Math.abs(px) > 1.5 || py > 5.4)) { limit = Math.max(2.4, s - .3); break; }
        if (pivot.z < -9.5 && !(Math.abs(px) < 3.3 && pz > -14) && Math.hypot(px - COURT.x, pz - COURT.z) > 12.7 && Math.hypot(pivot.x, pivot.z + 23) < 13.2 && py < 6.4) { limit = Math.max(2.4, s - .3); break; }
      }
      free = limit < free ? ease(free, limit, 24, dt) : ease(free, limit, 3, dt);
      if (free > limit + .25) free = limit + .25;
      trauma = Math.max(0, trauma - dt * 1.9);
      push = Math.max(0, push - dt * 5);
      const k = calm ? 0 : trauma * trauma;
      shake.set(Math.sin(clock * 51) * .17 + Math.sin(clock * 87) * .08, Math.sin(clock * 63) * .16, Math.sin(clock * 71) * .12).multiplyScalar(k);
      offset.set(dx, dy, dz).multiplyScalar(free - (calm ? 0 : push * .5));
      camera.position.copy(pivot).add(offset);
      // The hero stands a little below the middle so that the land ahead has the picture.
      look.copy(pivot);
      look.y += .25 + .45 * (1 - court) + foe * .75;
      let lens = portrait ? 56 : 48;
      if (shot.on > 0) {
        const s = smoothstep(0, 1, shot.on);
        camera.position.lerp(shot.at, s);
        look.lerp(shot.to, s);
        lens += (shot.lens - lens) * s;
      }
      camera.position.add(shake);
      if (Math.abs(camera.fov - lens) > .01) { camera.fov = lens; camera.updateProjectionMatrix(); }
      camera.lookAt(look);
      camera.updateMatrixWorld();
    }
  };
}
