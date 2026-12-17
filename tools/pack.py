"""Shrinks a static GLB: 16-bit positions, 8-bit normals and colours (KHR_mesh_quantization, which three.js reads).

uv run --no-project --with numpy python -I tools/pack.py <in.glb> <out.glb>
"""
import json
import pathlib
import struct
import sys

import numpy as np

KIND = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

data = pathlib.Path(sys.argv[1]).read_bytes()
size = struct.unpack('<I', data[12:16])[0]
gltf = json.loads(data[20:20 + size])
binary = data[28 + size:]
chunks, views, accessors, offset = [], [], [], 0


def read(index):
    a = gltf['accessors'][index]
    start = gltf['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
    n = a['count'] * WIDE[a['type']]
    values = np.frombuffer(binary, KIND[a['componentType']], n, start).reshape(a['count'], -1)
    return values / np.iinfo(values.dtype).max if a.get('normalized') else values


def write(values, component, kind, target, stride=None, **more):
    global offset
    raw = values.tobytes()
    raw += b'\0' * (-len(raw) % 4)
    view = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(raw), 'target': target}
    if stride:
        view['byteStride'] = stride
    chunks.append(raw)
    views.append(view)
    offset += len(raw)
    accessors.append({'bufferView': len(views) - 1, 'componentType': component, 'count': len(values), 'type': kind, **more})
    return len(accessors) - 1


def padded(values, kind):
    out = np.zeros((len(values), 4), kind)
    out[:, :values.shape[1]] = values
    return out


for node in gltf['nodes']:
    mesh = gltf['meshes'][node['mesh']]
    (part,) = mesh['primitives']
    old = part['attributes']
    position = read(old['POSITION']).astype(float)
    middle = (position.max(0) + position.min(0)) / 2
    reach = float(np.abs(position - middle).max())
    whole = np.round((position - middle) / reach * 32767).astype('<i2')
    color = read([v for k, v in old.items() if k.startswith('COLOR')][0])[:, :3]
    index = read(part['indices'])
    part['attributes'] = {
        'POSITION': write(padded(whole, '<i2'), 5122, 'VEC3', 34962, 8, normalized=True, min=[float(v) for v in whole.min(0)], max=[float(v) for v in whole.max(0)]),
        'NORMAL': write(padded(np.round(read(old['NORMAL']) * 127), 'i1'), 5120, 'VEC3', 34962, 4, normalized=True),
        'COLOR_0': write(padded(np.round(np.clip(color, 0, 1) * 255), 'u1') + np.array([0, 0, 0, 255], 'u1'), 5121, 'VEC4', 34962, 4, normalized=True),
    }
    small = len(position) < 65536
    part['indices'] = write(index.astype('<u2' if small else '<u4'), 5123 if small else 5125, 'SCALAR', 34963)
    # The node undoes the packing; its own place moves to a parent-free translation.
    place = np.array(node.get('translation', [0, 0, 0]))
    node.update(translation=[float(v) for v in place + middle], scale=[reach] * 3, extras={'origin': [float(v) for v in place]})

gltf.update(accessors=accessors, bufferViews=views, buffers=[{'byteLength': offset}],
            extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])
gltf['asset']['generator'] = 'ruin-isle tools/ruins.py'
text = json.dumps(gltf, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
body = b''.join(chunks)
pathlib.Path(sys.argv[2]).write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(body)) + struct.pack('<II', len(text), 0x4E4F534A) + text
                                      + struct.pack('<II', len(body), 0x004E4942) + body)
print(sys.argv[2], 28 + len(text) + len(body))
