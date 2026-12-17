"""Cuts the two KayKit characters down to what the game uses and gives them our colours.

uv run --no-project --with pillow --with numpy python -I tools/characters.py <Rogue_Hooded.glb> <Skeleton_Warrior.glb> <public dir>
Pass --hero-only as the fourth argument to leave the existing raider asset alone.
"""
import io
import json
import pathlib
import struct
import sys

import numpy as np
from PIL import Image

HERO_CLIPS = ['Idle', 'Running_A', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal',
              '2H_Melee_Attack_Spin', '1H_Melee_Attack_Chop', 'Dodge_Forward', 'Hit_A', 'Death_A', 'Cheer', 'Interact',
              'Walking_A', '2H_Melee_Idle', 'Jump_Start', 'Jump_Idle', 'Jump_Land']
RAIDER_CLIPS = ['Skeletons_Awaken_Floor', 'Idle_Combat', 'Walking_D_Skeletons']
HERO_PARTS = ['Rogue_ArmLeft', 'Rogue_ArmRight', 'Rogue_Body', 'Rogue_Head_Hooded', 'Rogue_LegLeft', 'Rogue_LegRight']
RAIDER_PARTS = ['Skeleton_Warrior_ArmLeft', 'Skeleton_Warrior_ArmRight', 'Skeleton_Warrior_Body', 'Skeleton_Warrior_Cloak',
                'Skeleton_Warrior_Eyes', 'Skeleton_Warrior_Head', 'Skeleton_Warrior_Jaw', 'Skeleton_Warrior_LegLeft', 'Skeleton_Warrior_LegRight']
# (row, column) of the 4 x 8 palette: top and bottom colour.
HERO_PAINT = {
    (1, 0): ('#ead0a0', '#a87a52'), (1, 1): ('#d2583a', '#7c2622'), (2, 1): ('#d2583a', '#7c2622'),
    (0, 5): ('#8d5a41', '#57332b'), (0, 6): ('#7a4738', '#472a28'), (1, 5): ('#8d5a41', '#57332b'), (1, 6): ('#7a4738', '#472a28'),
    (1, 7): ('#7a4738', '#472a28'), (2, 3): ('#8d5a41', '#57332b'), (2, 4): ('#7a4738', '#472a28'), (2, 5): ('#7a4738', '#472a28'),
    (0, 0): ('#f2c096', '#d98f68'), (3, 6): ('#f2c096', '#d98f68'), (3, 7): ('#f2c096', '#d98f68'),
}
RAIDER_PAINT = {
    (1, 2): ('#efe7c6', '#9aa07a'), (2, 0): ('#efe7c6', '#9aa07a'), (1, 1): ('#efe7c6', '#8c8f6b'), (3, 5): ('#e4dcb8', '#8c8f6b'),
    (0, 0): ('#efe7c6', '#9aa07a'), (3, 6): ('#efe7c6', '#9aa07a'),
    (1, 7): ('#6d4a78', '#33244a'), (2, 2): ('#6d4a78', '#33244a'),
    (0, 3): ('#7f9488', '#47594f'), (0, 4): ('#5d7266', '#35443d'), (1, 3): ('#7f9488', '#47594f'), (1, 4): ('#5d7266', '#35443d'),
    (0, 5): ('#75604d', '#4a3a35'), (0, 6): ('#64503f', '#3c302d'), (1, 5): ('#75604d', '#4a3a35'), (1, 6): ('#64503f', '#3c302d'),
    (2, 3): ('#75604d', '#4a3a35'), (2, 4): ('#64503f', '#3c302d'), (2, 5): ('#7f8f6a', '#4c5a44'), (2, 6): ('#6c7c58', '#414d3a'),
}
SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def repaint(png, paint):
    image = Image.open(io.BytesIO(png)).convert('RGB').resize((256, 128), Image.NEAREST)
    pixels = np.array(image).astype(float)
    for (row, column), (top, bottom) in paint.items():
        a, b = (np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) for c in (top, bottom))
        t = np.linspace(0, 1, 32)[:, None, None]
        pixels[row * 32:row * 32 + 32, column * 32:column * 32 + 32] = a * (1 - t) + b * t
    out = io.BytesIO()
    Image.fromarray(pixels.round().astype('uint8')).save(out, 'PNG', optimize=True)
    return out.getvalue()


def trim(source, target, parts, clips, paint):
    data = pathlib.Path(source).read_bytes()
    size = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    binary = data[28 + size:]
    nodes = gltf['nodes']
    names = {node['name']: i for i, node in enumerate(nodes)}
    drop = {i for i, n in enumerate(nodes) if 'mesh' in n and n['name'] not in parts or 'IK' in n['name'] or n['name'].startswith('control-')}
    keep = [i for i in range(len(nodes)) if i not in drop]
    renumber = {old: new for new, old in enumerate(keep)}

    chunks, views, accessors, seen = [], [], [], {}
    offset = 0

    def blob(raw, target_kind=None):
        nonlocal offset
        raw = raw + b'\0' * (-len(raw) % 4)
        view = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(raw)}
        if target_kind:
            view['target'] = target_kind
        chunks.append(raw)
        views.append(view)
        offset += len(raw)
        return len(views) - 1

    def read(index):
        accessor = gltf['accessors'][index]
        view = gltf['bufferViews'][accessor['bufferView']]
        step = SIZE[accessor['componentType']] * WIDE[accessor['type']]
        start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
        stride = view.get('byteStride', step)
        return b''.join(binary[start + i * stride:start + i * stride + step] for i in range(accessor['count']))

    def copy(index, kind=None):
        if index not in seen:
            accessor = dict(gltf['accessors'][index])
            accessor.pop('byteOffset', None)
            accessor['bufferView'] = blob(read(index), kind)
            accessors.append(accessor)
            seen[index] = len(accessors) - 1
        return seen[index]

    # The control bones carry no weight: leave them out of the skin and renumber the joints of every vertex.
    skin = gltf['skins'][0]
    held = [k for k, joint in enumerate(skin['joints']) if joint in renumber]
    slot = np.zeros(len(skin['joints']), int)
    slot[held] = range(len(held))
    binds = np.frombuffer(read(skin['inverseBindMatrices']), '<f4').reshape(-1, 16)[held]
    accessors.append({'bufferView': blob(binds.tobytes()), 'componentType': 5126, 'count': len(held), 'type': 'MAT4'})
    skins = [{'name': 'skin', 'joints': [renumber[skin['joints'][k]] for k in held], 'inverseBindMatrices': 0}]

    def joints(index):
        key = ('joints', index)
        if key not in seen:
            kind = {5121: 'u1', 5123: '<u2'}[gltf['accessors'][index]['componentType']]
            old = np.frombuffer(read(index), kind).reshape(-1, 4)
            accessors.append({'bufferView': blob(slot[old].astype('u1').tobytes(), 34962), 'componentType': 5121, 'count': len(old), 'type': 'VEC4'})
            seen[key] = len(accessors) - 1
        return seen[key]

    meshes, mesh_index = [], {}
    new_nodes = []
    for i in keep:
        node = dict(nodes[i])
        if 'children' in node:
            node['children'] = [renumber[c] for c in node['children'] if c in renumber]
            if not node['children']:
                del node['children']
        if 'mesh' in node:
            mesh = gltf['meshes'][node['mesh']]
            primitives = []
            for primitive in mesh['primitives']:
                attributes = {k: joints(v) if k == 'JOINTS_0' else copy(v, 34962) for k, v in primitive['attributes'].items() if k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')}
                primitives.append({'attributes': attributes, 'indices': copy(primitive['indices'], 34963), 'material': primitive['material']})
            mesh_index[node['mesh']] = len(meshes)
            meshes.append({'name': node['name'], 'primitives': primitives})
            node['mesh'] = len(meshes) - 1
        new_nodes.append(node)

    animations = []
    for animation in gltf['animations']:
        if animation['name'] not in clips:
            continue
        channels, samplers = [], []
        for channel in animation['channels']:
            node = channel['target'].get('node')
            if node not in renumber or channel['target']['path'] == 'scale':
                continue
            sampler = animation['samplers'][channel['sampler']]
            values = np.frombuffer(read(sampler['output']), '<f4').reshape(gltf['accessors'][sampler['output']]['count'], -1)
            path = channel['target']['path']
            # A still track that only repeats the rest pose says nothing.
            rest = np.array(nodes[node].get(path, [0, 0, 0, 1] if path == 'rotation' else [0, 0, 0]))
            if np.abs(values - rest).max() < 1e-4:
                continue
            samplers.append({'input': copy(sampler['input']), 'output': copy(sampler['output']), 'interpolation': sampler.get('interpolation', 'LINEAR')})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': renumber[node], 'path': path}})
        animations.append({'name': animation['name'], 'channels': channels, 'samplers': samplers})
    missing = set(clips) - {a['name'] for a in animations}
    if missing:
        raise SystemExit(f'missing clips: {missing}')

    image = gltf['bufferViews'][gltf['images'][0]['bufferView']]
    png = binary[image.get('byteOffset', 0):image.get('byteOffset', 0) + image['byteLength']]
    picture = blob(repaint(png, paint))
    scene = gltf['scenes'][0]
    out = {
        'asset': {'version': '2.0', 'generator': 'ruin-isle tools/characters.py, from KayKit (CC0)'},
        'scene': 0, 'scenes': [{'nodes': [renumber[n] for n in scene['nodes'] if n in renumber]}],
        'nodes': new_nodes, 'meshes': meshes, 'skins': skins, 'animations': animations,
        'materials': gltf['materials'], 'textures': [{'source': 0, 'sampler': 0}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9729}], 'images': [{'bufferView': picture, 'mimeType': 'image/png'}],
        'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': offset}],
    }
    text = json.dumps(out, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    body = b''.join(chunks)
    glb = struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(body)) + struct.pack('<II', len(text), 0x4E4F534A) + text \
        + struct.pack('<II', len(body), 0x004E4942) + body
    pathlib.Path(target).write_bytes(glb)
    print(target, len(glb))


if __name__ == '__main__':
    out = pathlib.Path(sys.argv[3])
    trim(sys.argv[1], out / 'hero.glb', HERO_PARTS, HERO_CLIPS, HERO_PAINT)
    if sys.argv[4:] != ['--hero-only']:
        trim(sys.argv[2], out / 'raider.glb', RAIDER_PARTS, RAIDER_CLIPS, RAIDER_PAINT)
