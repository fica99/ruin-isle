// Follows the hero from behind. Your hand wins over its own swing; walls and ground push it in, it eases back out.
import * as THREE from 'three';
import { clamp, smoothstep } from './geometry.js';

const ease = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-rate * dt));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const RAD = Math.PI / 180;

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 1400);
  const pivot = new THREE.Vector3(), look = new THREE.Vector3(), offset = new THREE.Vector3(), shake = new THREE.Vector3();
  let yaw = 0, pitch = 20 * RAD, hand = 0, length = 7.5, free = 7.5, spread = 0, trauma = 0, clock = 0, push = 0, foe = 0, squeeze = 0;
  const shot = { on: 0, at: new THREE.Vector3(), to: new THREE.Vector3(), lens: 48, free: false };
  let portrait = false, place, ground, foot = 0;
  return {
    camera, shot,
    /** Direction the picture looks at on the ground: forward is (sin, cos) of it. */
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    /** The limits of a stage, and the floor under a point of it (null over a hole). */
    place(camera, floor) { place = camera; ground = floor; },
    resize(w, h) {
      camera.aspect = w / h;
      portrait = w < h;
      camera.updateProjectionMatrix();
    },
    reset(hero) {
      yaw = Math.atan2(hero.fx, hero.fz);
      pitch = place.pitch;
      hand = 0;
      foot = hero.y;
      pivot.set(hero.x, hero.y + 1.35, hero.z);
      spread = foe = squeeze = 0;
      shot.on = 0;
      shot.free = false;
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
      const h = run.hero, { wide, foe: boss } = place.frame(run);
      clock += dt;
      hand = Math.max(0, hand - dt);
      spread = ease(spread, wide ? 1 : 0, 1.6, dt);
      foe = ease(foe, boss ? 1 : 0, 1.4, dt);
      pivot.x = ease(pivot.x, x + h.vx * .10, 11, dt);
      pivot.z = ease(pivot.z, z + h.vz * .10, 11, dt);
      // The land leads the eye: of a jump it takes a small part, down a hole it goes with him.
      foot = h.state === 'fallen' || h.state === 'held' ? y : Math.min(y, ground(x, z) ?? foot);
      pivot.y = ease(pivot.y, foot + (y - foot) * .2 + 1.35 + spread * .1, 7, dt);
      if (!hand) {
        // Swings behind your run, most when you run across the picture, not at all when you run at it.
        const pace = Math.hypot(h.vx, h.vz);
        if (pace > 1 && h.state === 'move') {
          const side = wrap(Math.atan2(h.vx, h.vz) - yaw);
          yaw = wrap(yaw + Math.sin(side) * (Math.abs(side) > 2.5 ? .15 : 1) * dt * (wide ? .55 : .95) * Math.min(1, pace / 5.5));
        }
        if (boss && boss.state !== 'wake') {
          // Keeps a large foe in the picture, slowly, so that your own steps still lead.
          const side = wrap(Math.atan2(boss.x - x, boss.z - z) - yaw), off = Math.max(0, Math.abs(side) - .30);
          yaw = wrap(yaw + Math.sign(side) * Math.min(off, 1.2) * dt * 1.7);
        }
        pitch = ease(pitch, place.pitch + (spread * 13 - foe * 9) * RAD, .9, dt);
      }
      const want = (portrait ? place.portrait.length : place.length) + spread * 2.1 + foe * 1.5;
      length = ease(length, want, 2, dt);
      // With a wall at your back the camera climbs and looks down instead of creeping into your hood.
      const back = place.room(pivot.x, pivot.z, -Math.sin(yaw), -Math.cos(yaw), length + .4, run) - .45;
      const climb = back < length * Math.cos(pitch) ? Math.acos(clamp(back / length, .60, 1)) : pitch;
      if (back < length * .75 && !hand && wide) {
        // Still tight: swing to the side where there is more room.
        const left = place.room(pivot.x, pivot.z, -Math.sin(yaw + .5), -Math.cos(yaw + .5), length + .4, run);
        const right = place.room(pivot.x, pivot.z, -Math.sin(yaw - .5), -Math.cos(yaw - .5), length + .4, run);
        yaw = wrap(yaw + Math.sign(left - right) * (1 - back / (length * .75)) * 2.2 * dt);
      }
      squeeze = ease(squeeze, Math.max(0, climb - pitch), 5, dt);
      const high = pitch + squeeze;
      const cp = Math.cos(high), dx = -Math.sin(yaw) * cp, dy = Math.sin(high), dz = -Math.cos(yaw) * cp;
      offset.set(dx, dy, dz);
      const limit = place.clip(pivot, offset, length, run);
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
      look.y += .25 + .45 * (1 - spread) + foe * .75;
      let lens = portrait ? place.portrait.lens : place.lens;
      if (shot.on > 0) {
        const s = smoothstep(0, 1, shot.on);
        camera.position.lerp(shot.at, s);
        look.lerp(shot.to, s);
        lens += (shot.lens - lens) * s;
        if (!shot.free) {
          offset.subVectors(camera.position, pivot);
          const distance = offset.length();
          if (distance > 0) {
            offset.divideScalar(distance);
            camera.position.copy(pivot).addScaledVector(offset, place.clip(pivot, offset, distance, run));
          }
        }
      } else shot.free = false;
      camera.position.add(shake);
      if (Math.abs(camera.fov - lens) > .01) { camera.fov = lens; camera.updateProjectionMatrix(); }
      camera.lookAt(look);
      camera.updateMatrixWorld();
    }
  };
}
