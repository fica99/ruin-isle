// Puts the stones of layout.js into the picture: one instanced draw per kind of stone.
import * as THREE from 'three';

const turn = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), p = new THREE.Vector3(), size = new THREE.Vector3(), m = new THREE.Matrix4();

export function instances(geometry, material, list, shadows = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, list.length);
  list.forEach((s, i) => {
    turn.set(s.tilt, s.yaw, s.roll ?? 0);
    mesh.setMatrixAt(i, m.compose(p.set(s.x, s.y, s.z), q.setFromEuler(turn), size.set(s.sx, s.sy, s.sz)));
  });
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export const byPiece = list => list.reduce((all, s) => ((all[s.piece] ??= []).push(s), all), {});
