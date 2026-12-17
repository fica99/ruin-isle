import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const clay = new T.MeshLambertMaterial({ vertexColors: true });
export const colors = { blob: 0x9258ce, boar: 0x4f79cd, spitter: 0x2eaeaf, boss: 0xad4385 };
export const gold = 0xffd95a, coral = 0xff4b2e;
const white = 0xfff9f2, ink = 0x272c50, cream = 0xf0deca;
export const orb = new T.SphereGeometry(1, 12, 8);
export const small = new T.SphereGeometry(1, 8, 5);
export const cone = new T.CylinderGeometry(0.14, 1, 1, 9, 3);
const dummy = new T.Object3D();
const tint = new T.Color();

export function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function part(shape, color, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const g = shape.clone();
  if (!g.index) g.setIndex(Array.from({length: g.attributes.position.count}, (_,i) => i));
  dummy.position.set(x, y, z);
  dummy.scale.set(sx, sy, sz);
  dummy.rotation.set(rx, ry, rz);
  dummy.updateMatrix();
  g.applyMatrix4(dummy.matrix);
  const rgb = new Float32Array(g.attributes.position.count * 3);
  tint.setHex(color);
  for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
  g.setAttribute('color', new T.BufferAttribute(rgb, 3));
  return g;
}
export function roundProfile(points, segments = 20) {
  const curve = new T.SplineCurve(points.map(([x, y]) => new T.Vector2(x, y)));
  const samples = curve.getPoints(points.length * 2);
  for (const p of samples) p.x = Math.max(0, p.x);
  return new T.LatheGeometry(samples, segments);
}
export function mesh(geometry, material = clay) {
  const result = new T.Mesh(geometry, material);
  result.castShadow = true;
  return result;
}
export function join(parts) {
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return geometry;
}

export function enemyModels() {
  const dropProfile = [[0,0], [.37,.025], [.52,.19], [.49,.49], [.34,.74], [.17,.85], [0,.88]];
  const drop = roundProfile(dropProfile, 20);
  const pear = roundProfile([[0,0], [.4,.03], [.51,.28], [.39,.60], [.34,1], [.21,1.22], [0,1.26]], 16);
  const bossEye = new T.SphereGeometry(1, 28, 16);
  const eyes = (p, gap, y, z, size, tilt = -.76, shape = orb) => {
    for (const side of [-1, 1]) {
      p.push(part(shape, white, side * gap, y, z, size, size * 1.07, size * .58, tilt));
      p.push(part(shape, ink, side * gap * .91, y - Math.sin(tilt) * size * .51, z + Math.cos(tilt) * size * .51, size * .43, size * .49, size * .23, tilt));
    }
  };
  const blob = [part(drop, colors.blob, 0, 0, 0, 1, 1, 1)];
  eyes(blob, .164, .62, .355, .154);
  const boar = [part(orb, colors.boar, 0, .43, -.05, .57, .40, .74),
    part(orb, 0x7093cb, 0, .33, .53, .35, .21, .25, .13)];
  for (const side of [-1, 1]) {
    boar.push(part(cone, cream, side * .32, .35, .61, .102, .37, .115, .42, 0, side * -.43));
    boar.push(part(orb, 0x7596ce, side * .38, .70, .23, .16, .25, .10, .2, 0, side * -.46));
    boar.push(part(small, 0x5777a9, side * .17, .37, .738, .06, .047, .022));
    for (const z of [-.43, .31]) boar.push(part(small, 0x6788bc, side * .37, .15, z, .15, .16, .21));
  }
  for (let i = 0; i < 5; i++) boar.push(part(cone, 0x3b5995, 0, .79 - i * .025, .21 - i * .18, .11, .24, .14, -.38));
  eyes(boar, .227, .66, .467, .153);
  const lip = new T.TorusGeometry(.145, .052, 7, 13);
  const spitter = [
    part(pear, colors.spitter, 0, 0, 0, 1, 1, 1),
    part(orb, 0x68c3bc, 0, .43, .317, .34, .34, .17),
    part(lip, 0x66c4bd, 0, .62, .467, 1, .94, 1, -.18),
    part(small, 0x33627a, 0, .62, .465, .12, .11, .027),
    part(orb, 0x3a986c, .11, 1.27, -.015, .28, .071, .115, 0, -.3, .55),
    part(small, 0x86c785, -.09, 1.25, 0, .18, .060, .085, 0, .2, -.6)
  ];
  eyes(spitter, .166, 1.00, .274, .147);
  const bossDrop = roundProfile(dropProfile, 72);
  const boss = [part(bossDrop, colors.boss, 0, 0, 0, 3.48, 3.4, 3.45)];
  bossDrop.dispose();
  const face = [];
  eyes(face, .43, 2.29, 1.29, .395, -1.04, bossEye);
  for (const side of [-1, 1]) {
    face.push(part(bossEye, 0x55234f, side * .43, 2.49, 1.19, .46, .142, .165, -1.04, 0, side * .28));
    face.push(part(orb, 0xc3629b, side * .77, 1.96, 1.43, .22, .102, .115, -.69));
  }
  const frown = new T.CatmullRomCurve3([
    new T.Vector3(-.49, 1.78, 1.58), new T.Vector3(-.28, 1.9, 1.62),
    new T.Vector3(0, 1.93, 1.65),
    new T.Vector3(.28, 1.9, 1.62), new T.Vector3(.49, 1.78, 1.58),
  ]);
  const mouth = new T.TubeGeometry(frown, 16, .082, 8, false);
  face.push(part(mouth, 0x54254c, 0,0,0,1,1,1));
  mouth.dispose();
  for (const side of [-1, 1]) {
    face.push(part(orb, 0x54254c, side * .49, 1.78, 1.58, .082, .082, .082));
  }
  boss.push(join(face).translate(0,-1.42,0).rotateX(-.29).translate(0,1.42,0));
  const rim = [[.47,.01],[.56,.01],[.61,.06],[.71,.27],[.72,.32],[.68,.36],[.58,.34],[.55,.29],[.47,.06],[.47,.01]];
  const band = new T.LatheGeometry(rim.map(([r,y]) => new T.Vector2(r,y)), 80);
  const vertices = band.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const a = Math.atan2(vertices.getX(i),vertices.getZ(i));
    const y = vertices.getY(i), point = ((1 + Math.cos(a*5))*.5)**1.2;
    vertices.setY(i,y + .49*point*T.MathUtils.smoothstep(y,.12,.29));
  }
  band.computeVertexNormals();
  const crown = [
    part(band, 0xffeacb, 0,0,0,1,1,1),
    part(bossEye, 0xbb8fdc, 0,.21,0,.627,.268,.627),
  ];
  band.dispose();
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5;
    crown.push(part(orb, 0x9d6dc2, Math.sin(a)*.665,.205,Math.cos(a)*.665,.092,.104,.046,-.29,a));
  }
  const tilted = join(crown).scale(1.3,1.3,1.3).rotateZ(-.16).rotateX(.13).translate(.11,2.80,-.48);
  boss.push(tilted);
  bossEye.dispose();
  drop.dispose();
  pear.dispose();
  lip.dispose();
  return { blob: join(blob), boar: join(boar), spitter: join(spitter), boss: join(boss) };
}

export function makeHero() {
  const navy = 0x303e76, blue = 0x526aa0;
  const skin = clay.clone();
  skin.emissive.setHex(0xaec5ff);
  skin.emissiveIntensity = 0;
  const head = new T.SphereGeometry(1, 24, 14);
  const legs = [];
  for (const side of [-1,1]) {
    legs.push(mesh(part(orb, navy, 0, .092, .038, .124, .103, .192), skin));
    legs.at(-1).position.x = side * .15;
  }
  const body = mesh(join([
    part(orb, navy, 0, .40, -.03, .30, .31, .24),
    part(head, navy, 0, .88, 0, .407, .43, .365),
    part(head, blue, 0, 1.05, .226, .348, .291, .186, -.92),
    part(orb, navy, -.30, .45, .05, .103, .192, .12, -.40, 0, -.2),
    part(orb, blue, .30, .57, .12, .10, .17, .105, -1.1, 0, .28),
    part(orb, 0xe6c98a, 0, .629, .13, .235, .064, .198, -.14),
    part(small, 0xffe7ad, .10, .58, .33, .082, .104, .036, -.34)
  ]), skin);
  const faceParts = [
    part(head, 0xfffbf1, 0, 0, .06, .296, .239, .130),
    part(small, ink, -.102, .032, .177, .041, .059, .027),
    part(small, ink, .102, .032, .177, .041, .059, .027),
    part(small, 0xeabfb9, -.187,-.05,.153,.044,.023,.017),
    part(small, 0xeabfb9, .187,-.05,.153,.044,.023,.017)
  ];
  const face = new T.Mesh(join(faceParts), new T.MeshBasicMaterial({ vertexColors: true }));
  face.rotation.x = -.94;
  face.position.set(0,1.10,.339);
  head.dispose();
  const cape = mesh(join([
    part(orb, navy, 0, -.28, -.055, .33, .44, .115, -.31),
    part(orb, blue, 0, -.52, -.138, .314, .13, .073, -.22)
  ]), skin);
  cape.position.set(0, .68, -.19);
  const root = new T.Group();
  root.add(body, face, cape, ...legs);
  return { root, skin, cape, legs };
}

export function makeStar() {
  const shape = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .48 : 1;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: .26, bevelEnabled: true, bevelThickness: .07, bevelSize: .075, bevelSegments: 2, steps: 1
  });
  geometry.translate(0, 0, -.13);
  return geometry;
}
