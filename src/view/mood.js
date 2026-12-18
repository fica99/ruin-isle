import * as THREE from 'three';

const vectors = {
  3: ['sun', 'sunlight', 'skylight', 'bounce', 'side', 'horizonAway', 'horizonSun', 'middleAway', 'middleSun', 'skyTop',
    'haloColor', 'aureoleColor', 'discColor', 'horizonCurve', 'sunMix', 'moteColor', 'stormColor', 'cloudTint',
    'seaDeep', 'seaShoal', 'seaClear', 'seaGlint', 'seaFoam'],
  4: ['skyHeights', 'halo', 'aureole', 'airDensity', 'airHeight', 'airRay', 'sunBands', 'fillBand', 'rim', 'rimShade', 'cloudBlend']
};
const uniformName = key => 'u' + key[0].toUpperCase() + key.slice(1);
export const air = { uStorm: { value: 0 }, uDisc: { value: new THREE.Vector2() } };
for (const [size, keys] of Object.entries(vectors)) {
  for (const key of keys) air[uniformName(key)] = { value: new THREE['Vector' + size]() };
}
air.uCloudTint.value.set(1, 1, 1);
air.uSun.value.set(0, 1, 0);
air.uSide.value.set(0, 1, 0);

const sea = { uSeaDeep: 'deep', uSeaShoal: 'shoal', uSeaClear: 'clear', uSeaGlint: 'glint', uSeaFoam: 'foam' };
const white = [1, 1, 1], noSea = [0, 0, 0], cloudBlend = [.12, .35, .16, .035];
const entries = Object.entries(air).filter(([key]) => key !== 'uStorm');
const directions = new Set(['uSun', 'uSide']);
function valueOf(mood, key) {
  const tail = key.slice(1), name = tail[0].toLowerCase() + tail.slice(1);
  if (name === 'cloudTint') return mood.clouds?.tint ?? white;
  if (name === 'cloudBlend') return mood.clouds?.blend ?? cloudBlend;
  if (sea[key]) return mood.sea?.[sea[key]] ?? noSea;
  return mood[name];
}

export function makeMood() {
  const from = entries.map(([, u]) => u.value.clone()), to = entries.map(([, u]) => u.value.clone());
  const turns = entries.map(([key]) => directions.has(key) ? new THREE.Quaternion() : null);
  const rotation = new THREE.Quaternion();
  let duration = 0, elapsed = 0;
  return {
    set(mood, seconds) {
      duration = seconds;
      elapsed = 0;
      for (let i = 0; i < entries.length; i++) {
        const [key, { value }] = entries[i];
        from[i].copy(value);
        to[i].fromArray(valueOf(mood, key));
        if (turns[i]) {
          to[i].normalize();
          turns[i].setFromUnitVectors(from[i], to[i]);
        }
        if (!seconds) value.copy(to[i]);
      }
    },
    update(dt) {
      if (elapsed >= duration) return;
      elapsed = Math.min(duration, elapsed + dt);
      for (let i = 0; i < entries.length; i++) {
        const value = entries[i][1].value, t = elapsed / duration;
        if (turns[i]) value.copy(from[i]).applyQuaternion(rotation.identity().slerp(turns[i], t));
        else value.lerpVectors(from[i], to[i], t);
      }
    }
  };
}
