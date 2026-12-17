import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { arc, bearing, trailPose } from './sim.js';

const COLORS = {
  ground: '#14737D', meadow: '#1F8F92', moss: '#43B0A4', shade: '#0B474E',
  fox: '#FF6A45', friends: ['#FFEBD6', '#E8A878', '#E9808C', '#F9C0B8'], rose: '#E8A1A3',
  cream: '#FFE9D2', petal: '#F8C7BC', ink: '#2B1B24', innerEar: '#9A3E43',
  butter: '#FFC531', amber: '#FFC66D', outline: '#0B3F45',
  sun: '#FFE1CB', sky: '#FFF4EA', bounce: '#70A6A0', rim: '#FFE3C6'
};
const CAMERA = {
  behind: 5.4, up: 8.4, fov: 46, ahead: 1.5,
  portraitBehind: 6.2, portraitUp: 10.2, portraitFov: 58, portraitAhead: 1.9,
  heroDistance: 6.2, heroHeight: 4.2, heroAngle: 2.25, heroFov: 42,
  heroLookAhead: 1.9, heroLookUp: 1, heroLookSide: .6,
  portraitHeroDistance: 7.7, portraitHeroAngle: 1.65, portraitHeroFov: 71,
  portraitHeroLookSide: 2.5, portraitHeroLookUp: .6
};
const LIGHT = { elevation: 32 * Math.PI / 180, strength: 2.75, fill: 2.15, shadowSize: 11, shadowMap: 2048 };
const TAU = 2 * Math.PI, FLIGHT = 0.45, HOLD = 0.12;
const { lerp, clamp, smoothstep, damp } = T.MathUtils;
const v = (x, y, z) => new T.Vector3(x, y, z);
const UP = v(0, 1, 0);
const EAST = v(1, 0, 0);
const color = value => new T.Color(value);
const rgb = value => `vec3(${color(value).toArray().map(n => n.toFixed(6)).join(', ')})`;
const tangent = (a, up) => a.addScaledVector(up, -a.dot(up)).normalize();
const ease = t => 1 - (1 - clamp(t, 0, 1)) ** 3;
const wave = age => age >= 0 && age < .32 ? Math.sin(age * 24 - 1.1) * .29 * (1 - age / .32) : 0;

function randomSource(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function shaderPosition(shader) {
  shader.vertexShader = 'varying vec3 vLocal;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\n vLocal = position;');
  shader.fragmentShader = 'varying vec3 vLocal;\n' + shader.fragmentShader;
}

function surfaceMaterial(props = false) {
  const material = new T.MeshStandardMaterial({ roughness: 1, toneMapped: false });
  material.customProgramCacheKey = () => String(props);
  material.onBeforeCompile = shader => {
    shaderPosition(shader);
    if (props) shader.vertexShader = shader.vertexShader.replace('vLocal = position;', 'vLocal = instanceMatrix[3].xyz;');
    shader.fragmentShader = `
      float cell(vec3 p) {
        p = fract(p * .3183099 + vec3(.11, .27, .43)) * 17.;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float field(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        vec2 e = vec2(0.,1.);
        return mix(mix(mix(cell(i), cell(i+e.yxx), f.x),
                       mix(cell(i+e.xyx),cell(i+e.yyx),f.x),f.y),
                   mix(mix(cell(i+e.xxy),cell(i+e.yxy),f.x),
                       mix(cell(i+e.xyy),cell(i+e.yyy),f.x),f.y),f.z);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float n = .78*field(vLocal * .74) + .22*field(vLocal * 1.83 + 12.);
      float aa = max(fwidth(n), .001);
      vec3 turf = mix(${rgb(COLORS.ground)}, ${rgb(COLORS.meadow)}, smoothstep(.53-aa, .53+aa, n));
      turf = mix(turf, ${rgb(COLORS.moss)}, smoothstep(.75-aa, .75+aa, n));
      ${props ? '' : 'turf *= 1. + .105 * (field(vLocal * 68.) - .5) * (1. - smoothstep(.45, 1.3, length(fwidth(vLocal))*68.));'}
    `).replace('#include <opaque_fragment>', `
      float light = dot(totalDiffuse, vec3(.2126,.7152,.0722));
      vec3 shade = ${rgb(COLORS.shade)} * turf / ${rgb(COLORS.ground)};
      vec3 surface = mix(shade, turf, smoothstep(.50, 1.1, light));
      ${props ? 'surface = mix(surface, turf, .52) * 1.29;' : ''}
      float edge = max(dot(${props ? 'normalize(mat3(viewMatrix) * vLocal)' : 'normal'}, normalize(vViewPosition)), 0.);
      float rim = 1. - smoothstep(.05, .21, edge);
      vec3 haze = mix(${rgb('#8ED2CC')}, ${rgb(COLORS.rim)}, smoothstep(.44, .97, rim));
      outgoingLight = mix(surface, haze, rim);
      #include <opaque_fragment>
    `);
  };
  return material;
}

function planet(radius) {
  const globe = new T.Mesh(new T.SphereGeometry(radius, 192, 120), surfaceMaterial());
  globe.receiveShadow = true;
  return globe;
}

const ball = new T.SphereGeometry(1, 20, 14);
const capsule = new T.CapsuleGeometry(1, 0.85, 6, 16);
const cone = new T.ConeGeometry(1, 2, 16);

function part(geometry, tint, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const g = geometry.clone();
  g.scale(sx, sy, sz).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  const c = color(tint), values = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < values.length; i += 3) c.toArray(values, i);
  g.setAttribute('color', new T.BufferAttribute(values, 3));
  return g;
}

function animal(species, coat) {
  const pieces = [];
  const add = (shape, tint, ...pose) => pieces.push(part(shape, tint, ...pose));
  const body = (...pose) => add(ball, coat, ...pose);
  const cream = (...pose) => add(ball, COLORS.cream, ...pose);
  const dark = (...pose) => add(ball, COLORS.ink, ...pose);
  const fox = species === 'fox';
  const headY = fox ? .66 : .49, headZ = fox ? .24 : .20;
  const headWidth = fox ? .32 : .275;
  body(0, fox ? .34 : .28, -.11, fox ? .27 : .255, fox ? .29 : .245, .34);
  cream(0, .27, .11, .19, .205, .15);
  body(0, headY, headZ, headWidth, fox ? .278 : .239, fox ? .29 : .248);
  for (const side of [-1, 1]) {
    for (const z of [-.28, .12]) body(side * .155, .078, z, .095, .084, .141);
    const eyeX = side * headWidth * .58, eyeZ = headZ + (fox ? .239 : .203);
    dark(eyeX, headY - .019, eyeZ, .044, .051, .035, 0, side * .45);
    cream(eyeX - .010, headY - .003, eyeZ + .030, .011, .012, .007);
    if (species === 'fox' || species === 'cat') {
      const y = headY + (fox ? .275 : .207), x = headWidth * .69;
      const height = fox ? .201 : .123, width = fox ? .129 : .092;
      add(cone, coat, side * x, y, headZ - .052, width, height, .086, -.12, 0, -side * .24);
      add(cone, COLORS.innerEar, side * (x + .006), y - .006, headZ + .008,
        width * .66, height * .70, .038, -.12, 0, -side * .24);
    } else if (species === 'bunny') {
      add(capsule, coat, side * .12, .701, .17, .068, .111, .055, -.14, 0, -side * .18);
      add(ball, COLORS.rose, side * .127, .741, .207, .042, .120, .029, -.14, 0, -side * .18);
    } else if (species === 'bear') {
      body(side * .217, .662, .15, .112, .107, .080);
      cream(side * .221, .667, .202, .063, .065, .035);
    } else {
      body(side * .201, .664, .15, .098, .102, .060, .43, 0, -side * .48);
      add(ball, COLORS.petal, side * .227, .650, .2, .058, .054, .034, .55, 0, -side * .49);
    }
  }
  if (fox) {
    cream(-.105, .552, .393, .164, .098, .135, .08, -.29, -.13);
    cream(.105, .552, .393, .164, .098, .135, .08, .29, .13);
    dark(0, .567, .524, .054, .035, .032);
    body(.064, .267, -.473, .153, .151, .245, .45, -.34);
    body(.160, .344, -.629, .163, .148, .207, .45, -.38);
    cream(.216, .411, -.754, .133, .129, .150, .51, -.40);
    add(ball, COLORS.butter, 0, .444, .024, .256, .080, .234, -.11);
    add(ball, COLORS.butter, -.185, .413, -.248, .067, .038, .21, .19, .46, .18);
  } else if (species === 'piglet') {
    add(ball, COLORS.petal, 0, .398, .427, .122, .079, .058);
    for (const x of [-.037, .037]) dark(x, .407, .478, .012, .014, .007);
    add(new T.TorusGeometry(.047, .019, 8, 16, 5.1), coat, 0, .322, -.438, 1, 1, 1, .16, .25);
  } else {
    cream(0, .407, .406, .111, .073, .071);
    dark(0, .430, .467, .031, .022, .019);
    if (species === 'bunny') add(ball, COLORS.rose, 0, .219, -.431, .109, .105, .099);
    if (species === 'bear') body(0, .237, -.424, .082, .073, .071);
    if (species === 'cat') {
      add(capsule, coat, .064, .246, -.433, .046, .105, .046, -1.01, 0, -.39);
      add(capsule, coat, .133, .375, -.516, .047, .103, .047, -.34, 0, -.18);
      body(.146, .487, -.543, .047, .054, .048);
    }
  }
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return merged;
}

function dressSurface(scene, radius, random) {
  const blade = new T.ConeGeometry(1, 2, 5);
  const fleck = new T.SphereGeometry(1, 6, 3);
  const grass = mergeGeometries([
    blade.clone().scale(.015, .046, .01).rotateZ(.31).translate(-.026, .04, .007),
    blade.clone().scale(.018, .065, .013).rotateX(-.22).translate(.003, .063, -.013),
    blade.scale(.014, .052, .011).rotateZ(-.28).translate(.028, .048, .011)
  ]);
  const flower = tint => mergeGeometries(Array.from({ length: 5 }, (_, i) => {
    const angle = i * TAU / 5;
    return part(fleck, tint, .033 * Math.sin(angle), .014, .033 * Math.cos(angle), .019, .008, .029, 0, angle);
  }));
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const turf = surfaceMaterial(true);
  const meshSets = [
    [grass, turf, 1800, .85, .58, .42],
    [flower(COLORS.cream), material, 550, .54, .51, .27],
    [flower(COLORS.petal), material, 350, .49, .48, .28],
    [fleck.scale(.082, .029, .056).translate(0, .004, 0), turf, 125, 0, .58, .42]
  ];
  const point = v(), center = v(), across = v(), along = v(), prop = new T.Object3D();
  for (const [geometry, paint, count, spread, size, variation] of meshSets) {
    const mesh = new T.InstancedMesh(geometry, paint, count);
    let i = 0;
    while (i < count) {
      spherePoint(center, random() * 2 - 1, random() * TAU);
      across.crossVectors(Math.abs(center.y) < .95 ? UP : EAST, center).normalize();
      along.crossVectors(center, across);
      const reach = spread * (.68 + .52 * random()) / radius;
      const left = count - i;
      const drift = !spread ? 1 : left <= 15 ? left : Math.min(left - 6, 6 + Math.floor(random() * 10));
      for (let j = 0; j < drift; j++) {
        const angle = j * 2.399963 + random() * .7, distance = reach * Math.sqrt((j + random()) / drift);
        point.copy(center).addScaledVector(across, distance * Math.cos(angle))
          .addScaledVector(along, distance * .72 * Math.sin(angle)).normalize();
        prop.position.copy(point).multiplyScalar(radius - .004);
        prop.quaternion.setFromUnitVectors(UP, point);
        prop.rotateY(random() * TAU);
        prop.scale.setScalar(size + random() * variation);
        prop.updateMatrix();
        mesh.setMatrixAt(i++, prop.matrix);
      }
    }
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

function spherePoint(point, y, angle) {
  const r = Math.sqrt(1 - y*y);
  return point.set(r * Math.cos(angle), y, r * Math.sin(angle));
}

function skyBalls(scene, random) {
  const material = new T.MeshLambertMaterial({ toneMapped: false });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = mix(diffuseColor.rgb, outgoingLight, .25);
      #include <opaque_fragment>
    `);
  };
  const mesh = new T.InstancedMesh(ball, material, 34), prop = new T.Object3D();
  const palette = ['#FFECD5', '#F8D6BD', '#EEC6B9'].map(color);
  for (let i = 0; i < mesh.count; i++) {
    spherePoint(prop.position, 1 - 2 * (i + .5) / mesh.count, i * 2.399963 + .57)
      .multiplyScalar(28 + 18 * random());
    prop.scale.setScalar(.25 + 1.05 * random() ** 1.5);
    prop.updateMatrix();
    mesh.setMatrixAt(i, prop.matrix);
    mesh.setColorAt(i, palette[i % palette.length]);
  }
  scene.add(mesh);
}

function beacon() {
  const geometry = new T.CylinderGeometry(.05, .15, 5.75, 32, 1, true).translate(0, 4.125, 0);
  return new T.Mesh(geometry, new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {
      amber: { value: color(COLORS.amber) }, peach: { value: color(COLORS.rim) }
    },
    vertexShader: `
      varying vec3 norm;
      varying vec3 eye;
      varying float height;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position,1.);
        norm = normalMatrix * normal;
        eye = -mv.xyz;
        height = uv.y;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 norm;
      varying vec3 eye;
      varying float height;
      uniform vec3 amber;
      uniform vec3 peach;
      void main() {
        float edge = max(0., dot(normalize(norm), normalize(eye)));
        float a = .59 * smoothstep(0.,.16,height) * pow(1.-height,1.3) * smoothstep(.02,.83,edge);
        gl_FragColor = vec4(mix(amber,peach,height),a);
        #include <colorspace_fragment>
      }
    `
  }));
}

function ring(tint, width) {
  const geometry = new T.RingGeometry(1 - width, 1, 72).rotateX(-Math.PI / 2);
  return new T.Mesh(geometry, new T.MeshBasicMaterial({
    color: tint, transparent: true, depthWrite: false, side: T.DoubleSide
  }));
}

function chevron() {
  const fill = new T.Shape();
  fill.moveTo(-.277, -.089);
  fill.lineTo(-.046, .174);
  fill.quadraticCurveTo(0, .227, .046, .174);
  fill.lineTo(.277, -.089);
  fill.quadraticCurveTo(.320, -.145, .266, -.184);
  fill.quadraticCurveTo(.229, -.211, .184, -.167);
  fill.lineTo(0, -.037);
  fill.lineTo(-.184, -.167);
  fill.quadraticCurveTo(-.229, -.211, -.266, -.184);
  fill.quadraticCurveTo(-.320, -.145, -.277, -.089);
  const points = fill.getPoints(9).slice(0, -1);
  const normal = (from, to) => new T.Vector2(from.y - to.y, to.x - from.x).normalize();
  const outline = new T.Shape(points.map((p, i) => {
    const bisector = normal(points[(i + points.length - 1) % points.length], p);
    const after = normal(p, points[(i + 1) % points.length]);
    bisector.add(after);
    return p.clone().addScaledVector(bisector, .052 / bisector.lengthSq());
  }));
  outline.holes.push(new T.Path(points));
  const mesh = (shape, tint) => new T.Mesh(new T.ShapeGeometry(shape, 9).rotateX(Math.PI / 2), new T.MeshBasicMaterial({
    color: tint, side: T.DoubleSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false
  }));
  const border = mesh(outline, COLORS.outline), top = mesh(fill, COLORS.butter), group = new T.Group();
  group.scale.setScalar(1.15);
  border.renderOrder = top.renderOrder = 10;
  group.add(border, top);
  return { group, top, border };
}

function particles(scene, random) {
  const count = 42;
  const mesh = new T.InstancedMesh(ball, new T.MeshStandardMaterial({ roughness: 1 }), count);
  const prop = new T.Object3D(), east = v(), north = v();
  const puffs = Array.from({ length: count }, (_, i) => {
    mesh.setColorAt(i, color(i % 3 ? COLORS.cream : COLORS.rose));
    return { at: v(), up: v(), velocity: v(), age: 1, size: 0 };
  });
  mesh.frustumCulled = false;
  scene.add(mesh);
  let next = 0;
  return {
    burst(up, radius, amount) {
      east.crossVectors(Math.abs(up.y) < .95 ? UP : EAST, up).normalize();
      north.crossVectors(up, east);
      for (let i = 0; i < amount; i++) {
        const puff = puffs[next++ % count], angle = (i + random() * .55) * TAU / amount;
        puff.up.copy(up);
        puff.age = 0;
        puff.size = .035 + random() * .045;
        const speed = 1.5 + random() * 1.65;
        puff.velocity.copy(east).multiplyScalar(speed * Math.cos(angle))
          .addScaledVector(north, speed * Math.sin(angle));
        puff.at.copy(up).multiplyScalar(radius + .12).addScaledVector(puff.velocity, .073);
      }
    },
    update(dt, reduced) {
      mesh.visible = false;
      if (reduced) return;
      for (let i = 0; i < count; i++) {
        const puff = puffs[i];
        if (puff.age >= .56) continue;
        puff.age = Math.min(.56, puff.age + dt);
        const t = puff.age / .56;
        const size = puff.size * (.6 + Math.sin(t * Math.PI)) * (1 - t);
        mesh.visible = true;
        prop.scale.setScalar(size);
        prop.position.copy(puff.at).addScaledVector(puff.velocity, puff.age).addScaledVector(puff.up, .87 * Math.sin(Math.PI * t));
        prop.updateMatrix();
        mesh.setMatrixAt(i, prop.matrix);
      }
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    },
    clear() {
      prop.scale.setScalar(0);
      prop.updateMatrix();
      for (let i = 0; i < count; i++) {
        puffs[i].age = 1;
        mesh.setMatrixAt(i, prop.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

export function createView(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const camera = new T.PerspectiveCamera(CAMERA.fov, 1, .1, 95);
  const scene = new T.Scene(), world = new T.Group();
  const random = randomSource(664913);
  scene.add(world);

  const sun = new T.DirectionalLight(COLORS.sun, LIGHT.strength);
  const fill = new T.HemisphereLight(COLORS.sky, COLORS.bounce, LIGHT.fill);
  const extent = LIGHT.shadowSize;
  Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: 48 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(LIGHT.shadowMap);
  sun.shadow.bias = -.00026;
  sun.shadow.normalBias = .029;
  sun.shadow.radius = 2;
  sun.castShadow = true;
  scene.add(sun, sun.target, fill);

  const felt = new T.MeshPhysicalMaterial({
    vertexColors: true, roughness: .91, sheen: .68, sheenRoughness: .91,
    sheenColor: color(COLORS.rim), specularIntensity: .47
  });
  felt.onBeforeCompile = shader => {
    shaderPosition(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 fibre = sin(vLocal * vec3(197., 243., 281.));
      float detail = 1. - smoothstep(.55, 2., 250.*length(fwidth(vLocal)));
      diffuseColor.rgb *= 1. + .044 * fibre.x * fibre.y * fibre.z * detail;
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor *= mix(.32, 1., smoothstep(.026, .075, diffuseColor.r));
    `);
  };
  const creamFlash = new T.MeshPhysicalMaterial({ color: COLORS.cream, roughness: .85, emissive: COLORS.cream, emissiveIntensity: .24 });
  const species = ['bunny', 'bear', 'cat', 'piglet'];
  const geometries = species.map((name, i) => animal(name, COLORS.friends[i]));
  function actor(geometry) {
    const anchor = new T.Group(), mesh = new T.Mesh(geometry, felt);
    mesh.castShadow = mesh.receiveShadow = true;
    anchor.add(mesh);
    scene.add(anchor);
    return { anchor, mesh, flight: null };
  }
  const fox = actor(animal('fox', COLORS.fox)), waiting = actor(geometries[0]), followers = [];
  const stars = new T.Group();
  const starPaint = new T.MeshStandardMaterial({ color: '#FFE08C', roughness: 1, emissive: '#FFE08C', emissiveIntensity: .42 });
  for (const size of [.081, .071, .059]) {
    const star = new T.Mesh(ball, starPaint);
    star.scale.setScalar(size);
    stars.add(star);
  }
  fox.anchor.add(stars);
  const column = beacon(), targetRing = ring(COLORS.butter, .09), impact = ring(COLORS.cream, .13);
  impact.material.toneMapped = targetRing.material.toneMapped = false;
  const arrow = chevron(), dust = particles(scene, randomSource(17452));
  scene.add(column, targetRing, impact, arrow.group);

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const up = v(), forward = v(), side = v(), smoothHeading = v(), sunward = v();
  const point = v(), heading = v(), localRight = v(), ground = v(), target = v(), dir = v();
  const prev = v(), startHeading = v(), flyAxis = v(), impactUp = v(), camLook = v(), shakeDir = v();
  const basis = new T.Matrix4();
  let radius, clock, gait, lean, arrowAngle, lastBearing, pickedAt, deathAge, deathIndex, deathBurst, deathSide;

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function reset(game) {
    if (radius === undefined) {
      radius = game.tuning.radius;
      world.add(planet(radius));
      dressSurface(world, radius, random);
      skyBalls(scene, randomSource(8802));
    }
    clock = gait = lean = 0;
    arrowAngle = lastBearing = game.friend ? bearing(game, game.friend.p) : 0;
    pickedAt = -Infinity;
    deathAge = deathIndex = -1;
    deathBurst = false;
    stars.visible = impact.visible = false;
    up.fromArray(game.p);
    smoothHeading.fromArray(game.h);
    sunward.crossVectors(up, smoothHeading).multiplyScalar(.9).addScaledVector(smoothHeading, -.49).normalize();
    for (const follower of followers) {
      follower.anchor.visible = false;
      follower.mesh.material = felt;
      follower.flight = null;
    }
    dust.clear();
  }

  function orient(object, p, h, elevation = 0) {
    localRight.crossVectors(p, h).normalize();
    basis.makeBasis(localRight, p, h);
    object.quaternion.setFromRotationMatrix(basis);
    object.position.copy(p).multiplyScalar(radius + elevation);
  }

  function motion(person, phase, hop, wave, bank, pitch = 0, spin = 0) {
    const lift = Math.abs(Math.sin(phase));
    const squash = .15 * (lift - .38) + wave;
    person.mesh.position.y = hop * lift;
    person.mesh.scale.set(1 - squash * .52, 1 + squash, 1 - squash * .31);
    person.mesh.rotation.set(pitch, spin, bank + Math.sin(phase) * .066);
  }

  function onEvent(event, game) {
    if (event.type === 'pickup') {
      const i = event.index;
      const person = followers[i] ??= actor(geometries[i % geometries.length]);
      const from = v().fromArray(event.from);
      const facing = tangent(v().fromArray(game.p), from);
      person.flight = { from, facing, at: clock };
      pickedAt = clock;
      if (!calm.matches) dust.burst(from, radius, 9);
    } else {
      deathAge = 0;
      deathIndex = event.follower;
      const hit = trailPose(game, (deathIndex + 1) * game.tuning.spacing);
      impactUp.fromArray(hit.p).add(prev.fromArray(game.p)).normalize();
      const first = trailPose(game, game.tuning.spacing);
      deathSide = prev.fromArray(first.p).sub(impactUp).dot(side) > 0 ? -1 : 1;
    }
  }

  function render(game, alpha, dt, state) {
    const reduced = calm.matches;
    const dead = state.mode === 'dead', running = state.mode === 'playing' && state.hero <= .12;
    if (dead) deathAge += dt;
    const afterHit = deathAge - (reduced ? 0 : HOLD);
    const tall = 1 - smoothstep(camera.aspect, .61, 1.03);
    const hero = smoothstep(reduced && state.mode !== 'ready' ? 0 : state.hero, 0, 1);
    const heroAngle = lerp(CAMERA.heroAngle, CAMERA.portraitHeroAngle, tall) + (reduced ? 0 : .03 * Math.sin(clock * .65));
    const motionDt = dead ? 0 : dt;
    clock += motionDt;
    const speed = Math.min(game.tuning.speedBase + game.count * game.tuning.speedPerFriend, game.tuning.speedMax);
    gait += motionDt * (running ? speed * 2.45 : 3.9);
    up.fromArray(game.prev.p).lerp(prev.fromArray(game.p), alpha).normalize();
    forward.fromArray(game.prev.h).lerp(prev.fromArray(game.h), alpha);
    tangent(forward, up);
    tangent(smoothHeading, up);
    smoothHeading.lerp(forward, 1 - Math.exp(-8 * motionDt)).normalize();
    tangent(sunward, up);
    side.crossVectors(smoothHeading, up);
    ground.copy(up).multiplyScalar(radius);
    sun.target.position.copy(ground);
    sun.position.copy(ground).addScaledVector(up, 21 * Math.sin(LIGHT.elevation))
      .addScaledVector(sunward, 21 * Math.cos(LIGHT.elevation));
    fill.position.copy(up);

    if (afterHit >= 0 && !deathBurst) {
      if (!reduced) dust.burst(impactUp, radius, 14);
      deathBurst = true;
    }
    impact.visible = afterHit >= 0 && (reduced || afterHit < .59);
    if (impact.visible) {
      const t = reduced ? 0 : afterHit / .59, size = reduced ? 1.14 : lerp(.70, 1.48, ease(t));
      impact.position.copy(impactUp).multiplyScalar(radius + .027);
      impact.quaternion.setFromUnitVectors(UP, impactUp);
      impact.scale.setScalar(size);
      impact.material.opacity = (1 - t) ** 2;
    }
    dust.update(dead && afterHit < 0 ? 0 : dt, reduced);

    const height = reduced ? .5 : 1;
    const pickAge = clock - pickedAt;
    lean = damp(lean, state.turn * .30, 12, motionDt);
    point.copy(up);
    heading.copy(forward);
    if (afterHit >= 0 && !reduced) {
      const recoil = ease(afterHit / .24), bounce = .12 * Math.sin(afterHit * 16) * Math.exp(-5.5 * afterHit);
      point.addScaledVector(forward, -(.13 * recoil + bounce) / radius)
        .addScaledVector(side, .21 * deathSide * recoil / radius).normalize();
      tangent(heading, point);
    }
    orient(fox.anchor, point, heading);
    motion(fox, gait, height * (running || dead ? .15 : .048), wave(pickAge), lean,
      running || dead ? .13 : -.04, hero * (Math.PI - heroAngle - .43));
    fox.mesh.scale.multiplyScalar(1 + hero * lerp(.06, .18, tall));
    if (afterHit >= 0) {
      const sit = reduced ? 1 : ease(afterHit / .32);
      fox.mesh.position.y = reduced ? 0 : Math.max(0, Math.sin(afterHit * 10)) * .35 * Math.exp(-3.7 * afterHit);
      fox.mesh.scale.set(1 + .12 * sit, 1 - .25 * sit, 1 + .05 * sit);
      fox.mesh.rotation.set(lerp(.13, -.16, sit), -1.15 * deathSide * sit, 0);
      stars.visible = true;
      for (let i = 0; i < stars.children.length; i++) {
        const a = i * TAU / stars.children.length + (reduced ? .6 : afterHit * 4.8);
        stars.children[i].position.set(.40 * Math.cos(a), 1.20 + .075 * Math.sin(a), .24 + .34 * Math.sin(a));
      }
    }

    for (let i = 0; i < game.count; i++) {
      const person = followers[i], pose = trailPose(game, (i + 1) * game.tuning.spacing + (1 - alpha) * game.stepLength);
      person.anchor.visible = true;
      point.fromArray(pose.p);
      heading.fromArray(pose.h);
      let elevation = 0, spin = 0, landing = 0;
      if (person.flight) {
        const age = clock - person.flight.at;
        if (age < FLIGHT) {
          const t = age / FLIGHT, s = smoothstep(t, 0, 1), from = person.flight.from;
          const angle = Math.acos(clamp(from.dot(point), -1, 1));
          flyAxis.crossVectors(from, point);
          if (flyAxis.lengthSq() < 1e-10) flyAxis.crossVectors(from, person.flight.facing);
          point.copy(from).applyAxisAngle(flyAxis.normalize(), angle * s);
          startHeading.copy(person.flight.facing).applyAxisAngle(flyAxis, angle * s);
          heading.lerp(startHeading, 1 - s);
          tangent(heading, point);
          elevation = Math.sin(t * Math.PI) * (reduced ? .84 : 2.1);
          spin = reduced ? 0 : s * TAU;
        } else {
          landing = wave(age - FLIGHT);
          if (age >= FLIGHT + .32) person.flight = null;
        }
      }
      const struck = i === deathIndex && afterHit >= 0;
      if (struck) {
        if (!reduced) elevation += .63 * Math.sin(Math.PI * clamp(afterHit / .48, 0, 1));
        person.mesh.material = !reduced && afterHit < .24 ? creamFlash : felt;
      }
      orient(person.anchor, point, heading, elevation);
      motion(person, gait - (i + 1) * .70, height * .12,
        wave(pickAge - (i + 1) * .035) + landing, 0, .11, spin);
    }

    const beaconVisible = Boolean(game.friend) && afterHit < 0;
    waiting.anchor.visible = column.visible = targetRing.visible = beaconVisible;
    arrow.group.visible = beaconVisible && state.mode !== 'ready' && state.hero <= .12;
    if (beaconVisible) {
      point.fromArray(game.friend.p);
      tangent(heading.copy(up), point);
      orient(waiting.anchor, point, heading);
      waiting.mesh.geometry = geometries[game.count % geometries.length];
      motion(waiting, clock * 5.5, height * .16, 0, 0);
      column.position.copy(waiting.anchor.position);
      column.quaternion.copy(waiting.anchor.quaternion);
      targetRing.position.copy(point).multiplyScalar(radius + .018);
      targetRing.quaternion.copy(column.quaternion);
      const pulse = reduced ? 0 : Math.sin(clock * 4.2);
      targetRing.scale.setScalar(.69 + .075 * pulse);
      targetRing.material.opacity = .9 - .1 * pulse;
      if (arrow.group.visible) {
        lastBearing = bearing(game, game.friend.p, lastBearing);
        const delta = lastBearing - arrowAngle;
        arrowAngle += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-14 * motionDt));
        dir.crossVectors(forward, up).multiplyScalar(Math.sin(arrowAngle)).addScaledVector(forward, Math.cos(arrowAngle));
        const theta = (1.65 + (reduced ? 0 : .084 * Math.sin(clock * 5.8))) / radius;
        point.copy(up).multiplyScalar(Math.cos(theta)).addScaledVector(dir, Math.sin(theta));
        heading.copy(dir).multiplyScalar(Math.cos(theta)).addScaledVector(up, -Math.sin(theta));
        orient(arrow.group, point, heading, .022);
        const opacity = smoothstep(arc(game, game.p, game.friend.p), 1.7, 2.6);
        arrow.top.material.opacity = opacity;
        arrow.border.material.opacity = opacity;
      }
    }

    const angle = hero * heroAngle;
    const back = lerp(lerp(CAMERA.behind, CAMERA.portraitBehind, tall), lerp(CAMERA.heroDistance, CAMERA.portraitHeroDistance, tall), hero);
    const rise = lerp(lerp(CAMERA.up, CAMERA.portraitUp, tall), CAMERA.heroHeight, hero);
    camera.position.copy(ground).addScaledVector(up, rise)
      .addScaledVector(smoothHeading, -back * Math.cos(angle)).addScaledVector(side, -back * Math.sin(angle));
    target.copy(ground).addScaledVector(smoothHeading, lerp(lerp(CAMERA.ahead, CAMERA.portraitAhead, tall), CAMERA.heroLookAhead, hero));
    target.addScaledVector(side, hero * lerp(CAMERA.heroLookSide, CAMERA.portraitHeroLookSide, tall))
      .addScaledVector(up, hero * lerp(CAMERA.heroLookUp, CAMERA.portraitHeroLookUp, tall));
    if (afterHit >= 0) {
      const closer = reduced ? 1 : ease(afterHit / .65);
      camLook.copy(impactUp).multiplyScalar(radius + .65);
      camera.position.sub(camLook).applyAxisAngle(impactUp, deathSide * closer * 35 * Math.PI / 180)
        .multiplyScalar(1 - .25 * closer).add(camLook);
      target.lerp(camLook, .82 * closer);
      if (!reduced && afterHit < .27) {
        const force = .12 * (1 - afterHit / .27) ** 2;
        shakeDir.copy(side).multiplyScalar(Math.sin(afterHit * 77)).addScaledVector(up, .32 * Math.sin(afterHit * 111));
        camera.position.addScaledVector(shakeDir, force);
      }
    }
    camera.up.copy(up);
    camera.lookAt(target);
    const fov = lerp(lerp(CAMERA.fov, CAMERA.portraitFov, tall), lerp(CAMERA.heroFov, CAMERA.portraitHeroFov, tall), hero);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
  }

  return { resize, reset, render, onEvent };
}
