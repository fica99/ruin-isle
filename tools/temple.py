"""Builds the temple of the prologue: a kit of worn stones that the stage repeats, and the few pieces that stand once.

blender -b --factory-startup -P tools/temple.py -- <out.glb>
uv run --no-project --with numpy python -I tools/pack.py <out.glb> public/temple.glb
Places match src/levels/temple/land.js; where the kit stands is src/view/stages/temple/layout.js.
Kit pieces stand on their own origin: steps and floor stones hang from their top face, wall stones and the rest stand on their foot.
"""
import math
import pathlib
import sys

import bpy

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
bpy.ops.wm.read_factory_settings(use_empty=True)
from stone import R, Stone, made  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1]
scene = bpy.context.scene
COURT = (0, 32, -135)       # the fight court: centre and floor
DOOR = (52, 33.5, -139)     # the door court
FRONT = -153                # the temple's face


# ---------------------------------------------------------------- the kit
for i in range(3):
    # A step stone, 1.2 wide and .5 deep; its front edge is worn round where feet went over it.
    s = Stone(f'k_step{i}')
    s.block(0, -.5, 0, 1.2, .5, .5, bevel=.05 + .02 * i, rough=.025, tint=.35 + .2 * i)
    for v in s.bm.verts:
        if v.co.z > -.02 and v.co.y < -.18:
            v.co.z -= .035 * (1 - abs(v.co.x) / .6)
    s.done()
for i in range(3):
    s = Stone(f'k_flag{i}')
    s.block(0, -.3, 0, 1.0, .3, 1.0, bevel=.05, rough=.03, tint=.3 + .2 * i)
    s.done()
for i in range(3):
    s = Stone(f'k_wall{i}')
    s.block(0, 0, 0, 1.1, .62, .9, bevel=.08 + .02 * i, rough=.05)
    s.done()
s = Stone('k_cope')
s.block(0, 0, 0, 1.3, .32, 1.1, bevel=.1, rough=.03, tint=.8)
s.done()
for i in range(3):
    # Cliff rock, not a pebble: a few broad faces, a flat wet top, and ledges where the strata weather out.
    s = Stone(f'k_rock{i}')
    s.rock(0, 0, 0, 1, 1, 1, detail=3, rough=.12)
    for v in s.bm.verts:
        z = v.co.z
        if z > .45:
            v.co.z = .45 + (z - .45) * .25                  # the top weathers flat
        band = math.floor((z + 1) * 3.2 + i * .37)
        ledge = .93 + .07 * ((band % 2) * 2 - 1) + .03 * math.sin(band * 2.3 + i)
        v.co.x *= ledge
        v.co.y *= ledge
    s.done(weighted=False)

# A brazier: a fluted foot and a wide bowl; the coals glow.
s = Stone('k_brazier')
s.drum(0, 0, 0, .42, .2, sides=10, top=.34, tint=.2)
s.drum(0, .2, 0, .2, .62, sides=8, flutes=True, tint=.3)
s.drum(0, .82, 0, .26, .12, sides=10, top=.62, tint=.4)
s.drum(0, .94, 0, .62, .22, sides=12, top=.66, tint=.5)
s.ball(0, 1.12, 0, .46, detail=2, tint=.1, glow=1)
for v in s.bm.verts:
    if v.co.z > 1.12:               # only the top of the coals shows over the rim
        v.co.z = 1.12 + (v.co.z - 1.12) * .25
s.done()

# A tall post of the terrace's open parapet.
s = Stone('k_post')
s.block(0, 0, 0, .42, .95, .42, bevel=.06, rough=.03, tint=.6)
s.block(0, .95, 0, .56, .14, .56, bevel=.05, tint=.8)
s.done()


# ---------------------------------------------------------------- the fight court: a disc of flagstones round a sunken sun
s = Stone('court')
cx, cy, cz = COURT
s.drum(cx, cy - 1.2, cz, 10, 1.2, sides=48, bevel=.12, rough=0, tint=.35)
for ring, (r0, r1, n) in enumerate(((3.3, 5.6, 14), (5.6, 7.9, 22), (7.9, 10.0, 30))):
    for k in range(n):
        a0, a1 = math.tau * k / n, math.tau * (k + 1) / n
        a, r = (a0 + a1) / 2, (r0 + r1) / 2
        w = r * (a1 - a0) - .06
        s.block(cx + math.sin(a) * r, cy - .1, cz + math.cos(a) * r, w, .12, r1 - r0 - .06, yaw=a, bevel=.04, rough=.02)
# The sun lies a step down; its rays can glow while the sword burns near them.
s.drum(cx, cy - .26, cz, 3.3, .16, sides=40, bevel=.04, rough=0, tint=.15)
s.sun((cx, cy - .1, cz), (0, 1, 0), 3.0, depth=.06, up=(0, 0, -1))
# A low rim round it with gaps where the stairs and the terrace come in.
for k in range(46):
    a = math.tau * (k + .5) / 46
    if abs(math.sin(a)) < .25 and math.cos(a) > 0 or abs(math.cos(a)) < .3 and math.sin(a) > 0:
        continue
    s.block(cx + math.sin(a) * 10.4, cy - .05, cz + math.cos(a) * 10.4, 1.55, .55 + R.random() * .3, .8, yaw=a, bevel=.08, rough=.05)
s.done()

# ---------------------------------------------------------------- the door court and the threshold
s = Stone('doorcourt')
dx, dy, dz = DOOR
s.drum(dx, dy - 1.2, dz, 12, 1.2, sides=56, bevel=.12, rough=0, tint=.4)
for ring, (r0, r1, n) in enumerate(((0, 4, 1), (4, 8, 20), (8, 12, 34))):
    for k in range(n):
        if n == 1:
            s.drum(dx, dy - .12, dz, 4, .12, sides=28, bevel=.04, rough=0, tint=.2)
            continue
        a0, a1 = math.tau * k / n, math.tau * (k + 1) / n
        a, r = (a0 + a1) / 2, (r0 + r1) / 2
        s.block(dx + math.sin(a) * r, dy - .1, dz + math.cos(a) * r, r * (a1 - a0) - .06, .12, r1 - r0 - .06, yaw=a, bevel=.04, rough=.02)
s.ring((dx, dy + .01, dz), (0, 1, 0), 3.4, 3.8, .04, glow=0, tint=.9)
# A rim round it, open to the terrace in the west and to the threshold in the north; lower and broken over the sea.
for k in range(54):
    a = math.tau * (k + .5) / 54
    if math.sin(a) < -.8 or (math.cos(a) < -.94):
        continue
    sea = max(0, math.sin(a)) * max(0, math.cos(a)) * 2
    s.block(dx + math.sin(a) * 12.4, dy - .05, dz + math.cos(a) * 12.4, 1.55, .75 - .3 * sea + R.random() * .25, .8, yaw=a, bevel=.08, rough=.06)
for i in range(5):
    s.block(dx, dy - .1, -149.4 - i * .78, 5, .12, .74, bevel=.04, rough=.02, tint=.6)
s.done()

# ---------------------------------------------------------------- the temple's face, its door, two towers and the dome
s = Stone('front')
y0, door_w, door_h = 33.5, 5, 8
for side in (-1, 1):
    x_in, x_out = dx + side * (door_w / 2 + 1.2), dx + side * 17
    # A stepped plinth the wall stands on, stopped short of the door.
    for k in range(3):
        a, b = sorted((x_in + side * k * .35, x_out + side * .4))
        s.block((a + b) / 2, y0 - .05 + k * .4, FRONT + 1.5 - k * .45, b - a, .42, 1.1, bevel=.06, rough=.02, tint=.45)
    # The wall in big cut stones, with two carved bands that run across it.
    s.wall(x_in, FRONT, x_out, FRONT, lambda t: y0 + 15.5, thick=2.2, foot=y0 + 1.2, long=3.1, course=1.75)
    for band in (6.2, 11.6):
        a, b = sorted((x_in, x_out))
        s.block((a + b) / 2, y0 + band, FRONT + 1.15, b - a, .55, .5, bevel=.08, rough=.01, tint=.85)
        s.waves(a + .3, b - .3, y0 + band + .27, FRONT + 1.42, size=.34)
    for k in range(3):        # buttresses
        x = dx + side * (6.4 + k * 4.4)
        s.block(x, y0, FRONT + 1.3, 1.5, 13.4 - k * 1.6, 1.8, bevel=.14, rough=.04, tint=.5)
        s.block(x, y0 + 13.4 - k * 1.6, FRONT + 1.3, 1.9, .5, 2.2, bevel=.1, rough=.02, tint=.85)
# The door: three frames stepping back into the wall, a lintel and the island's sun over it.
for k in range(3):
    w, h = door_w + 2.6 - k * .9, door_h + 1.3 - k * .45
    for side in (-1, 1):
        s.block(dx + side * (w / 2 - .35), y0, FRONT + .9 - k * .7, .7, h, .75, bevel=.08, rough=.02, tint=.75 - k * .15)
    s.block(dx, y0 + h, FRONT + .9 - k * .7, w + .2, .7, .75, bevel=.08, rough=.02, tint=.8 - k * .15)
s.block(dx, y0 + door_h + 2.0, FRONT - .4, door_w + 6, 6.6, 1.0, bevel=.1, rough=.02, tint=.5)
s.sun((dx, y0 + door_h + 5.0, FRONT + .12), (0, 0, 1), 2.6, depth=.12)
# The dark inside of the door, deep behind the frames.
s.block(dx, y0, FRONT - 3.4, door_w + .4, door_h + .2, .3, bevel=0, rough=0, tint=0)
s.block(dx, y0 + 15.5, FRONT, 34.5, 1.2, 2.8, bevel=.14, rough=.03, tint=.8)
s.done()
for side, name in ((-1, 'tower_left'), (1, 'tower_right')):
    s = Stone(name, (dx + side * 14, y0, FRONT - 5))
    tx, tz = dx + side * 14, FRONT - 5
    s.drum(tx, y0, tz, 3.6, 2, sides=16, bevel=.12, tint=.3)
    s.drum(tx, y0 + 2, tz, 3.1, 22, sides=16, top=2.7, bevel=.1, tint=.4)
    s.drum(tx, y0 + 24, tz, 3.2, .8, sides=16, bevel=.1, tint=.8)
    s.drum(tx, y0 + 24.8, tz, 2.4, 4.2, sides=12, top=2.2, bevel=.08, tint=.5)
    # A tall window that holds the light; the lantern on top is the light itself.
    s.block(tx, y0 + 25.4, tz + 2.25, .9, 2.8, .3, bevel=0, rough=0, tint=0, glow=1)
    s.drum(tx, y0 + 29, tz, 2.8, .5, sides=12, bevel=.08, tint=.8)
    s.drum(tx, y0 + 29.5, tz, 1.4, 3.6, sides=8, top=.05, bevel=.02, tint=.6)
    s.done()
s = Stone('dome', (dx, y0, FRONT - 15))
s.drum(dx, y0, FRONT - 15, 10.5, 17, sides=28, bevel=.14, tint=.35)
s.drum(dx, y0 + 17, FRONT - 15, 11, .9, sides=28, bevel=.12, tint=.8)
s.ball(dx, y0 + 17.9, FRONT - 15, 9.6, detail=3, tint=.5, glow=0)
s.drum(dx, y0 + 26.8, FRONT - 15, 1.6, 3.2, sides=10, bevel=.06, tint=.8)
s.block(dx, y0 + 27.4, FRONT - 15, 2.4, 1.6, 2.4, bevel=0, rough=0, tint=0, glow=1)
s.done()

# ---------------------------------------------------------------- the broken edge of the hole at the second landing
for edge_z, facing in ((-97, -1), (-99.2, 1)):
    s = Stone('lip_south' if facing < 0 else 'lip_north')
    for k in range(9):
        x = -4.2 + (k + .5) * 8.4 / 9
        bite = R.uniform(.05, .45)
        s.block(x, 26 - .8, edge_z + facing * (bite / 2 - .5), 8.4 / 9 - .05, .8, 1.0 - bite, bevel=.06, rough=.08, tint=.3)
        # Broken stones hang into the gap from each lip: the edge reads as torn, not as a seam.
        s.block(x + R.uniform(-.1, .1), 26 - 1.9, edge_z - facing * R.uniform(.15, .45), 8.4 / 9 * R.uniform(.5, .9), R.uniform(.6, 1.1), R.uniform(.3, .6),
                tilt=facing * R.uniform(.25, .7), roll=R.uniform(-.3, .3), bevel=.05, rough=.1, tint=.15)
    for side in (-1, 1):       # rubble heaped at both ends of each lip, where nobody walks
        for i in range(3):
            s.rock(side * R.uniform(3.6, 4.4), 26 + .1, edge_z + facing * R.uniform(.2, .8), R.uniform(.25, .45), R.uniform(.2, .35), R.uniform(.25, .4), detail=1, rough=.3)
    s.done()

# ---------------------------------------------------------------- the island below, seen from the terrace (src/view/stages/temple/layout.js HILLS)
FIRE_SHIFT = [8, -10, 12, 6]           # layout.js ISLAND: each fire a little off its hill's top
HILLS = [(150, -112, 21, 46), (210, -152, 27, 50), (268, -82, 36, 38), (190, -50, 17, 56), (215, -100, 11, 110)]


def island_height(x, z):
    h = -5
    for hx, hz, top, radius in HILLS:
        d = (x - hx) ** 2 + (z - hz) ** 2
        h = max(h, top * math.exp(-d / radius ** 2) - 5 + 5 * math.exp(-d / (radius * 1.6) ** 2))
    return h


FIRES = [(HILLS[i][0] + FIRE_SHIFT[i], HILLS[i][1]) for i in range(4)]
import bmesh  # noqa: E402
from mathutils import noise as nz  # noqa: E402
s = Stone('island')
grid = bmesh.new()
X0, X1, Z0, Z1, STEP = 80, 350, -230, 40, 6
rows = []
for j in range(int((Z1 - Z0) / STEP) + 1):
    row = []
    for i in range(int((X1 - X0) / STEP) + 1):
        x, z = X0 + i * STEP, Z0 + j * STEP
        y = island_height(x, z) + nz.noise((x * .05, z * .05, 1.7)) * 3 + nz.noise((x * .13, z * .13, 4.2)) * 1.6 * max(0, island_height(x, z)) / 20 - 6
        # Flat and true where the beacons stand, so their bowls sit on the land the stage expects.
        for (fx, fz) in FIRES:
            calm = math.exp(-((x - fx) ** 2 + (z - fz) ** 2) / 90)
            y += (island_height(fx, fz) - 6 - y) * calm
        row.append(grid.verts.new((x, -z, y)))
    rows.append(row)
for a, b in zip(rows, rows[1:]):
    for i in range(len(a) - 1):
        grid.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
bmesh.ops.recalc_face_normals(grid, faces=grid.faces)
s.take(grid, .25)
# The meadow's ruin on the first hill: a ring of broken pillars; the far temple on the third: a dome and two towers.
for k in range(7):
    a = k / 7 * math.tau
    s.block(150 + math.sin(a) * 11, island_height(150, -112) - 6.5, -112 + math.cos(a) * 11, 2, 3.5 + (k % 3) * 2.6, 2, bevel=.25, rough=.1, tint=.7)
top = island_height(268, -82) - 6.5
s.drum(268, top, -82, 7, 6, sides=12, tint=.6)
s.ball(268, top + 6, -82, 6.2, detail=2, tint=.6, glow=0)
for side in (-1, 1):
    s.drum(268 + side * 8.5, top, -82, 1.8, 13, sides=8, tint=.6)
s.done(weighted=False)

material = bpy.data.materials.new('stone')
for thing in made:
    thing.data.materials.append(material)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.world = bpy.data.worlds.new('w')
scene.world.light_settings.distance = 2.2
for thing in made:
    for other in made:
        other.hide_render = other is not thing
    colors = thing.data.color_attributes['Color'].data
    old = [tuple(c.color) for c in colors]
    bpy.ops.object.select_all(action='DESELECT')
    thing.select_set(True)
    bpy.context.view_layer.objects.active = thing
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    colors = thing.data.color_attributes['Color'].data
    for slot, was in zip(colors, old):
        slot.color = (slot.color[0], was[1], was[2], 1)
for thing in made:
    thing.hide_render = False
    thing.data.materials.clear()

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_normals=True, export_texcoords=False,
                          export_materials='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False)
tris = sum(sum(len(p.vertices) - 2 for p in t.data.polygons) for t in made)
print('TRIANGLES', tris, {t.name: sum(len(p.vertices) - 2 for p in t.data.polygons) for t in made})
