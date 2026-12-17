import * as T from 'three';
import { clay, cone, join, mesh, orb, part, randomSource, small } from './models.js';

const blade = new T.CylinderGeometry(.07, 1, 1, 4, 1, true);
const box = new T.BoxGeometry();
const tint = new T.Color();
const dummy = new T.Object3D();

function terrainMaterial(grass) {
  const material = clay.clone();
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float rock; varying vec3 land, slope; varying float altitude, stone;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      land = position;
      stone = rock;
      slope = mat3(modelMatrix) * normal;
      altitude = (modelMatrix * vec4(position,1.)).y;
    `);
    shader.fragmentShader = 'varying vec3 land, slope; varying float altitude, stone;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      ${grass ? `
        float curl = land.z*.62 + land.x*.37 + 1.38*sin(land.x*.22) + .36*sin(land.z*.53);
        float mowing = smoothstep(-.52,.68,cos(curl));
        float radius = length(land.xz);
        float pathDistance = abs(radius - (12.7 + .76*sin(land.x*.28) + .31*sin(land.z*.47)));
        float path = (1. - smoothstep(.56,.90,pathDistance)) * smoothstep(-.20,-.02,land.y);
        diffuseColor.rgb *= mix(vec3(.84,.95,1.04),vec3(1.04,1.025,.94),mowing);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.42,.64,.161),path*(.54+.12*sin(land.x*.74+land.z*.38)));
      ` : ''}
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float sun = clamp(dot(normalize(slope),normalize(vec3(-.64,.51,-.43)))*.52+.51,0.,1.);
      vec3 limestone = vColor.rgb * mix(vec3(.63,.67,.72),vec3(1.11,1.08,1.00),sun);
      outgoingLight = mix(outgoingLight,limestone,stone);
      outgoingLight = mix(outgoingLight,vec3(.65,.75,.86),.33*(1.-smoothstep(-15.,-3.,altitude)));
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => grass ? 'main-turf' : 'shelf';
  return material;
}

const turf = terrainMaterial(true), shelfClay = terrainMaterial(false);

function island(radius, depth, phase) {
  const rim = [
    [.0,0,0x95d367], [.12,0,0x95d367], [.24,0,0x95d367], [.36,0,0x95d367],
    [.48,0,0x95d367], [.60,0,0x95d367], [.73,0,0x95d367], [.86,0,0x95d367],
    [.96,0,0xa1d775], [1,0,0xb0dd7a], [1.021,-.028,0xa1ce70], [1.044,-.09,0x98c56c],
    [1.061,-.23,0x77b369], [1.065,-.40,0x71ab68], [1.062,-.47,0xd9bb8e],
    [1.063,-.63,0xf3dfb8], [1.051,-1.13,0xf0d8ae], [1.025,-1.42,0xe3c393],
    [1.019,-1.55,0xd9b98c], [1.034,-1.70,0xf3dfb8], [1.029,-2.05,0xeacc9e],
    [1.002,-2.58,0xe4c59b], [.973,-2.76,0xd5b58f], [.982,-2.91,0xf0d8b3],
    [.964,-3.23,0xe9cda2], [.884,-4.06,0xe0bd92], [.854,-4.17,0xd9b98c],
    [.843,-4.33,0xf2d7ab], [.72,-5.05,0xe4c49e], [.57,-5.95,0xd8bb9f],
    [.40,-6.63,0xcab9b5], [.19,-7.25,0xc4bbca], [0,-7.50,0xc3bbcc]
  ];
  const segments = radius > 10 ? 144 : 48, positions = [], rgb = [], strata = [], indices = [];
  for (let row = 0; row < rim.length; row++) {
    const [r, y, hex] = rim[row];
    for (let i = 0; i < segments; i++) {
      const a = i / segments * Math.PI * 2;
      const wave = Math.sin(a * 7 + phase) * .012 + Math.sin(a * 3 - phase) * .019 + Math.sin(a * 17) * .004;
      const rr = radius * r * (1 + wave * (row < 10 ? 0 : 1 + Math.min(1.9, -y * .31)));
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const cut = row < 10 ? 0 : (.35 * Math.cos(a * 4 + y * .62) + .15 * Math.sin(9 * a + y * .35)) * Math.min(1, -y * .54);
      positions.push(x + Math.max(0, -y - 3) * .34, (y + cut) * depth, z);
      tint.setHex(hex);
      if (row > 9) tint.multiplyScalar(1 + wave * 1.4);
      rgb.push(tint.r, tint.g, tint.b);
      strata.push(Number(row >= 14));
      if (row > 0) {
        const p = (row - 1) * segments + i, q = (row - 1) * segments + (i + 1) % segments;
        indices.push(p, q, p + segments, q, q + segments, p + segments);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.setAttribute('rock', new T.Float32BufferAttribute(strata, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  const ground = mesh(g, radius > 10 ? turf : shelfClay);
  ground.receiveShadow = true;
  ground.castShadow = false;
  return ground;
}

export function dressWorld(scene) {
  const random = randomSource(7876);
  scene.add(island(16, 1.60, .3));
  const props = [], details = [], crags = [];
  const tree = (x, y, z, s) => {
    props.push(part(cone, 0xa7857a, x, y + .52*s, z, .23*s, 1.18*s, .23*s));
    props.push(part(orb, 0x538a73, x, y + 1.13*s, z, .81*s, .62*s, .69*s));
    props.push(part(orb, 0x69a481, x - .15*s, y + 1.55*s, z - .04*s, .63*s, .61*s, .60*s));
    props.push(part(orb, 0x8fbb89, x - .22*s, y + 1.98*s, z, .43*s, .50*s, .44*s));
  };
  for (const [x,z,s] of [[-12.7,-10.55,1.22],[-11.7,-11.73,.82],[-3.8,-16.02,.94],[8.7,-14.25,1.1],[9.7,-13.64,.74],[15.8,-4.9,.88]]) tree(x, -.21, z, s);
  for (const [x,y,z,r] of [[-20,-5,4,2.3], [20,-7,-5,2.6], [-19,-9,-18,1.7]]) {
    const shelf = island(r, .39, x);
    shelf.position.set(x,y,z);
    scene.add(shelf);
    tree(x - .37, y, z - .42, .68);
    tree(x + .61, y, z + .32, .48);
  }
  const mastX = -15.6, mastZ = -5.7;
  props.push(part(cone, 0xb7a08a, mastX, .62, mastZ, .075, 1.64, .075));
  props.push(part(small, 0xf1e5d0, mastX, 1.49, mastZ, .10, .10, .10));
  for (let i = 0; i < 3; i++) props.push(part(box, i === 1 ? 0xf3e6d5 : 0x9a87ba, mastX + .43, 1.35 - i * .14, mastZ, .86, .14, .055, 0, -.1, -.085));
  const stone = new T.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 34; i++) {
    const a = random() * Math.PI * 2, near = Math.sin(a) > 0;
    const r = 16.3 + random() * .45, s = .14 + random() * .37;
    props.push(part(stone, i % 3 ? 0xc8c6ae : 0xacaab0, Math.cos(a)*r, -.06, Math.sin(a)*r, s, s * (near ? .43 : .72), s * .76, .2, a));
    if (i % 3 === 0) crags.push(part(orb, 0xe6c9a0, Math.cos(a)*15.95, -1.5 - random() * 1.8, Math.sin(a)*15.95, .64 + random()*.5, .53 + random()*.6, .67, .23, a, -.29));
  }
  const drifts = [[.30,18],[.82,42],[1.67,56],[2.37,42],[2.98,34],[3.68,21],[4.31,25],[5.56,32],[6.02,24]];
  const plants = [];
  for (const [center,count] of drifts) {
    for (let i = 0; i < count; i++) {
      const a = center + (random() + random() - 1)*.25;
      plants.push([a, 14.3 + random()*2.47, i % 4 === 0, i % 3 === 0]);
    }
  }
  for (let i = 0; i < 52; i++) plants.push([random()*Math.PI*2, 3 + 10.6*Math.sqrt(random()), i % 9 === 0, false]);
  for (const [a,r,flower,clover] of plants) {
    const x = Math.cos(a)*r, z = Math.sin(a)*r, s = .56 + random() * .72;
    const green = r > 14 ? 0x63ac51 : 0x79b45a;
    for (let j = -1; j <= 1; j++) details.push(part(blade, green, x + j*.064*s, .106*s, z, .046*s, (.23 - Math.abs(j)*.05)*s, .038*s, .13, a, j*-.40));
    if (clover) for (let j = 0; j < 3; j++) {
      const b = a + j*2.094;
      details.push(part(small, 0x5cae6e, x + Math.cos(b)*.10*s, .033, z + Math.sin(b)*.10*s, .13*s, .036, .091*s, 0, -b));
    }
    if (flower) {
      const hue = a > 1.1 && a < 2.8 ? 0xc4a5ec : 0xfff5ec;
      details.push(part(cone, 0x609864, x, .119*s, z, .027*s, .253*s, .025*s));
      for (let j = 0; j < 4; j++) {
        const b = j * Math.PI / 2 + a;
        details.push(part(small, hue, x + Math.cos(b)*.067*s, .253*s, z + Math.sin(b)*.067*s, .068*s, .032*s, .055*s, .13, -b));
      }
      details.push(part(small, 0xf6efeb, x, .273*s, z, .038*s, .033*s, .038*s));
    }
  }
  const scenery = mesh(join(props));
  const grass = mesh(join(details));
  grass.castShadow = false;
  grass.receiveShadow = true;
  const stoneClay = clay.clone();
  stoneClay.emissive.setHex(0x8e5a3a);
  stoneClay.emissiveIntensity = .40;
  scene.add(scenery, grass, new T.Mesh(join(crags),stoneClay));

  return cloudBank(scene, random);
}

function cloudBank(scene, random) {
  const geometry = new T.SphereGeometry(1, 20, 12);
  const material = new T.ShaderMaterial({
    vertexShader: `
      varying vec3 dome;
      varying vec3 world;
      void main() {
        vec4 p = modelMatrix * instanceMatrix * vec4(position,1.);
        dome = normalize(mat3(instanceMatrix) * normal / vec3(2.4,1.,2.4));
        world = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 dome;
      varying vec3 world;
      void main() {
        float sun = dot(normalize(dome), normalize(vec3(-.55,.84,-.25)));
        vec3 c = mix(vec3(.48,.56,.77), vec3(1.,.976,.916), smoothstep(-.66,.74,sun));
        float haze = max(smoothstep(35.,110.,length(world.xz)), .53*(1.-smoothstep(-29.,-13.,world.y)));
        gl_FragColor = vec4(mix(c,vec3(.72,.86,.92),haze * .87),1.);
        #include <colorspace_fragment>
      }`
  });
  const group = new T.Group();
  const base = new T.InstancedMesh(new T.SphereGeometry(1, 12, 8), material, 114);
  const cloud = new T.InstancedMesh(geometry, material, 200);
  let layer = base;
  let index = 0;
  const puff = (x,y,z,s,h) => {
    dummy.position.set(x,y,z);
    dummy.scale.set(s*(1 + random()*.32),h,s*(.84 + random()*.29));
    dummy.rotation.set(0,0,0);
    dummy.updateMatrix();
    layer.setMatrixAt(index++, dummy.matrix);
  };
  for (let z = -108; z <= 94; z += 20) {
    for (let x = -104; x <= 104; x += 22) {
      const y = -23 - random()*5;
      puff(x + (random()-.5)*13,y,z + (random()-.5)*11,13+random()*7,4+random()*4);
    }
  }
  base.count = index;
  layer = cloud;
  index = 0;
  for (let i = 0; i < 39; i++) {
    const a = i*2.3999632, r = 17 + i*1.77;
    const x = Math.cos(a)*r, z = Math.sin(a)*r;
    const y = -9.6 - random()*4 - r*.026, size = 4 + random()*3;
    for (let j = 0; j < 5; j++) {
      const b = j*2.3999632, d = j ? size*(.49+random()*.69) : 0;
      puff(x + Math.cos(b)*d,y - d*.27 + random()*1.9,z + Math.sin(b)*d,size*(.53+random()*.55),size*(.41+random()*.27));
    }
  }
  cloud.count = index;
  group.add(base, cloud);
  scene.add(group);
  return group;
}
