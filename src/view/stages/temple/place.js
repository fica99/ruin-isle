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

/** A kit piece's shape in metres about its own origin: tools/pack.py keeps positions small and puts their scale on the node. */
export function kitGeometry(mesh) {
  mesh.updateMatrix();
  const source = mesh.geometry, geometry = new THREE.BufferGeometry(), v = new THREE.Vector3();
  const { position, normal, color } = source.attributes, normals = new THREE.Matrix3().getNormalMatrix(mesh.matrix);
  const at = new Float32Array(position.count * 3), facing = new Float32Array(normal.count * 3);
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix).toArray(at, i * 3);
    v.fromBufferAttribute(normal, i).applyNormalMatrix(normals).toArray(facing, i * 3);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(facing, 3));
  geometry.setAttribute('color', color);
  geometry.setIndex(source.index);
  geometry.computeBoundingSphere();
  return geometry;
}

export const byPiece = list => list.reduce((all, s) => ((all[s.piece] ??= []).push(s), all), {});
