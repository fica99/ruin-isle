// Split the static, single-scene GLB written by pack.py.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [from, to, ...names] = process.argv.slice(2);
if (!to || !names.length || resolve(from) === resolve(to) || new Set(names).size !== names.length) {
  throw new Error('Usage: node tools/split.mjs <source.glb> <kit.glb> <node> ...');
}

function read(path) {
  const glb = readFileSync(path), length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + length));
  const binary = glb.subarray(28 + length);
  if (glb.readUInt32LE(0) !== 0x46546c67 || glb.readUInt32LE(4) !== 2 || glb.readUInt32LE(8) !== glb.length ||
      glb.readUInt32LE(16) !== 0x4e4f534a || glb.readUInt32LE(24 + length) !== 0x004e4942 ||
      json.buffers.length !== 1 || json.scenes.length !== 1 || json.nodes.some(n => n.children || n.mesh === undefined)) {
    throw new Error(`Expected a packed static GLB in ${path}`);
  }
  return { json, binary };
}

function pack(template, selected) {
  const json = {
    ...template, nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
    scenes: [{ ...template.scenes[0], nodes: [] }]
  };
  let offset = 0;
  const chunks = [];
  for (const [source, node] of selected) {
    const mesh = source.json.meshes[node.mesh];
    const accessor = index => {
      const a = source.json.accessors[index], v = source.json.bufferViews[a.bufferView];
      const at = v.byteOffset ?? 0, chunk = source.binary.subarray(at, at + v.byteLength);
      json.bufferViews.push({ ...v, byteOffset: offset });
      json.accessors.push({ ...a, bufferView: json.bufferViews.length - 1 });
      chunks.push(chunk);
      offset += chunk.length;
      if (offset % 4) {
        const pad = Buffer.alloc(4 - offset % 4);
        chunks.push(pad);
        offset += pad.length;
      }
      return json.accessors.length - 1;
    };
    json.meshes.push({ ...mesh, primitives: mesh.primitives.map(part => ({
      ...part, indices: accessor(part.indices),
      attributes: Object.fromEntries(Object.entries(part.attributes).map(([key, index]) => [key, accessor(index)]))
    })) });
    json.scenes[0].nodes.push(json.nodes.length);
    json.nodes.push({ ...node, mesh: json.meshes.length - 1 });
  }
  json.buffers.push({ byteLength: offset });
  const raw = Buffer.from(JSON.stringify(json)), text = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 32);
  raw.copy(text);
  const header = Buffer.alloc(20), body = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + text.length + offset, 8);
  header.writeUInt32LE(text.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  body.writeUInt32LE(offset); body.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, text, body, ...chunks]);
}

const source = read(from), target = existsSync(to) ? read(to) : null;
const move = new Set(names), selected = source.json.nodes.filter(n => move.has(n.name));
if (selected.length !== names.length) throw new Error('Each name must match one node in the source GLB');
const previous = target ? target.json.nodes.filter(n => !move.has(n.name)).map(n => [target, n]) : [];
const kept = source.json.nodes.filter(n => !move.has(n.name)).map(n => [source, n]);
const kit = pack(target?.json ?? source.json, [...previous, ...selected.map(n => [source, n])]);
const rest = pack(source.json, kept);
writeFileSync(to, kit);
writeFileSync(from, rest);
