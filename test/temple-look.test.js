import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ground, SPOTS } from '../src/levels/temple/land.js';
import { PIECES } from '../src/view/stages/temple/index.js';
import { FLIGHTS, FLOORS, GATES, layout, treads } from '../src/view/stages/temple/layout.js';
import { byPiece, instances, kitGeometry } from '../src/view/stages/temple/place.js';
import { makeStorm } from '../src/view/stages/temple/storm.js';

const lists = Object.values(layout());
const asset = readFile(new URL('../public/temple.glb', import.meta.url)).then(async bytes => {
  const { scene } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''
  );
  const parts = new Map();
  scene.traverse(mesh => { if (mesh.isMesh) parts.set(mesh.name, mesh); });
  return { bytes: bytes.length, scene, parts };
});

test("the temple's stones carry the feet where the level does", async () => {
  const { parts } = await asset;
  const stage = new THREE.Group();
  const material = new THREE.MeshBasicMaterial();
  for (const name of PIECES) stage.add(parts.get(name).clone());
  for (const list of lists) {
    for (const [name, stones] of Object.entries(byPiece(list))) {
      stage.add(instances(kitGeometry(parts.get(name)), material, stones));
    }
  }

  const { x, z, hx, hz, tall } = GATES.court;
  const slab = new THREE.Mesh(kitGeometry(parts.get('k_flag1')), material);
  const floor = ground.height(x, z);
  slab.scale.set(hx * 2, tall / .3, hz * 2);
  slab.position.set(x, floor - .02, z);
  stage.add(slab);
  stage.updateMatrixWorld(true);

  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0), east = new THREE.Vector3(1, 0, 0);
  const origin = new THREE.Vector3(), failures = [];
  const first = (x, z, y = ground.height(x, z)) => {
    ray.set(origin.set(x, y + 3, z), down);
    return ray.intersectObjects(stage.children, false)[0]?.point.y ?? -Infinity;
  };
  const probe = (label, x, z, expected, got, passes) => {
    if (!passes) failures.push(`${label} (${x.toFixed(3)}, ${z.toFixed(3)}) expected ${expected}, got ${got}`);
  };
  const stands = (label, x, z, y = ground.height(x, z)) => {
    const got = first(x, z, y);
    probe(label, x, z, `${y.toFixed(3)} ± 0.08 m`, got.toFixed(3), Math.abs(got - y) <= .08);
  };
  // Off the joints: the masons break them a half stone apart, so these points lie on a stone in every row.
  for (const { z } of treads()) for (const x of [-2.1, .3, 2.7]) stands('tread', x, z);
  for (const seam of [-10, -46, -56, -92, -108, -124]) {
    for (const offset of [-.3, .3]) for (const x of [-1.75, .3, 2.7]) stands('seam', x, seam + offset);   // off the flagstones' joints too
  }
  for (const x of [-3, 0, 3]) {
    for (const z of [-96.8, -99.4]) stands('lip', x, z, 26);
    const got = first(x, -98.1, 26);
    probe('hole', x, -98.1, 'at most 20 m', got.toFixed(3), got <= 20);
  }
  for (const [label, points] of [
    ['fight court', [[0, -135], [-4, -135], [2, -140], [0, -130], [6, -134]]],
    ['terrace', [[10.5, -134.5], [15.5, -136.5], [25.5, -134.5], [34.5, -136.5], [40.5, -134.5]]],
    ['door court', [[52, -139], [47, -139], [57, -139], [52, -145], [52, -133]]],
    ['threshold', [[51, -149.4], [52, -150.18], [53, -150.96], [51, -151.74], [52, -152.52]]]
  ]) {
    for (const [x, z] of points) stands(label, x, z);
  }

  const edge = (x, z) => {
    const walk = ground.walk(x, z);
    if (walk < .25 || walk > .6) return;
    const y = ground.height(x, z), got = first(x, z, y);
    probe('edge', x, z, `below ${(y - 1).toFixed(3)} or above ${(y + .25).toFixed(3)} m`,
      got.toFixed(3), got < y - 1 || got > y + .25);
  };
  const sides = [
    ...FLIGHTS.map(([from, to, , , half]) => [from, to, half]),
    ...FLOORS.filter(([a, b]) => a === -b).map(([, half, to, from]) => [from, to, half])
  ];
  for (const [from, to, half] of sides) {
    for (let z = from - .5; z > to; z--) for (const side of [-1, 1]) edge(side * (half + .425), z);
  }
  for (const [centre, radius] of [[SPOTS.fight, 10], [SPOTS.doorCourt, 12]]) {
    for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12, r = radius + .425;
      edge(centre.x + Math.sin(angle) * r, centre.z + Math.cos(angle) * r);
    }
  }

  ray.set(origin.set(x - 2, floor + 1, z), east);
  ray.far = 4;
  const openHits = ray.intersectObjects(stage.children, false);
  probe('open gate', x, z, 'clear for ±2 m', openHits.map(hit => hit.point.x.toFixed(3)).join(', '), !openHits.length);
  slab.position.y += tall;
  slab.updateMatrixWorld(true);
  const shutHit = ray.intersectObjects(stage.children, false)[0];
  probe('shut gate', x, z, 'first hit on slab at floor + 1 m', shutHit?.point.toArray().join(', ') ?? 'no hit', shutHit?.object === slab);
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('the temple asset holds its budget', async () => {
  const { parts, scene, bytes } = await asset;
  const names = new Set([...PIECES, 'k_flag1', ...lists.flatMap(list => list.map(s => s.piece))]);
  const missing = [...names].filter(name => !parts.has(name));
  let triangles = 0;
  scene.traverse(mesh => {
    if (mesh.isMesh) triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
  });
  const failures = [
    missing.length && `missing meshes: ${missing.join(', ')}`,
    triangles > 120000 && `${triangles} triangles, limit 120000`,
    bytes > 1300000 && `${bytes} bytes, limit 1300000`
  ].filter(Boolean);
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('each lightning is reported once, with a new id and its place', () => {
  const cues = [], camera = new THREE.PerspectiveCamera(), frame = { real: 1 / 60, tier: { rain: .5 } };
  const storm = makeStorm(e => cues.push(e)), again = makeStorm(e => cues.push(e));
  for (let i = 0; i < 60 * 60; i++) { storm.update(frame, false, camera); again.update(frame, true, camera); }
  assert.ok(cues.length >= 8, `${cues.length} flashes in a minute`);
  assert.equal(new Set(cues.map(e => e.id)).size, cues.length);
  for (const e of cues) assert.ok(e.type === 'flash' && Number.isFinite(e.x) && Number.isFinite(e.z) && Math.hypot(e.x, e.z) > 200);
});
