"""Builds every stone thing on the island: ruin, gates, mirrors, chests, Warden, tusker, blades, temple.

blender -b --factory-startup -P tools/ruins.py -- <out.glb>
Places match src/levels/meadow/land.js.
After packing, split the shared parts with tools/split.mjs: ruins.glb kit.glb h_blade r_blade r_mask.
"""
import math
import pathlib
import sys

import bpy
from mathutils import noise

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
bpy.ops.wm.read_factory_settings(use_empty=True)
from stone import R, Stone, at, made, plateau, ragged  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1]
F = 1.6  # height of the floor
scene = bpy.context.scene


def ring_point(a, r):
    """On a circle round the court centre; a = 0 points north, to the temple."""
    return r * math.sin(a), -23 - r * math.cos(a)


def from_north(a):
    return abs((a + math.pi) % math.tau - math.pi)


def gate_house(s, z, side_x, courses, spring, radius, arch_stones):
    for side in (-1, 1):
        for k in range(courses):
            s.block(side * side_x, F - .4 + k * .74, z, 1.85, .72, 2.5 + (k % 2) * .16, yaw=R.gauss(0, .012), bevel=.11)
        s.block(side * side_x, F - .5, z, 2.3, .75, 3.0, bevel=.12)
        s.block(side * (side_x - .05), F + spring - .32, z, 2.2, .32, 2.9, bevel=.09)
        s.waves(side * side_x - .8, side * side_x + .8, F + spring - .8, z + 1.36, .3)
        for k in range(5):
            w = [.85, .85, 1.05, 1.5, 2.2][k]
            if spring + .08 + k * .73 < spring + radius + .9:
                s.block(side * (side_x + .85 - w / 2 - .1), F + spring + .08 + k * .73, z, w, .7, 2.05, bevel=.08)
    s.arch(0, z, F + spring, radius, 2.3, .95, arch_stones)


# ---------------------------------------------------------------- front wall and gate house
s = Stone('ruin')
s.wall(-19, 1.8, -7.2, 1.8, plateau([(0, 1.4), (.10, 2.5), (.22, 5.0), (.50, 5.0), (.56, 3.4), (.70, 2.6), (.80, 4.4), (1, 5.0)]), 1.7, .7, 1.75, .92)
s.wall(7.2, 1.8, 19, 1.8, plateau([(0, 5.9), (.26, 5.9), (.32, 4.2), (.42, 2.4), (.58, 1.8), (.66, 4.1), (.84, 4.1), (.92, 2.0), (1, 1.2)]), 1.7, .7, 1.75, .92)
for side, high in ((-1, 10), (1, 6)):                           # two towers, the right one broken
    for k in range(high):
        w, h = 3.1 - k * .045, .95
        y = F - .6 + k * h
        loose = max(0, k - high + 3) * .035
        left = R.uniform(.36, .64) if k % 2 else R.uniform(.42, .58)
        for j, (o, p_) in enumerate(((-.5 + left / 2, left), (left / 2, 1 - left))):
            if side > 0 and k >= high - 2 and j == 1:
                continue
            s.block(side * 5.75 + o * w, y, 2.0, w * p_ - .035, h - .03, 2.9 - k * .03 + R.gauss(0, .04), yaw=R.gauss(0, .012 + loose), roll=R.gauss(0, loose), bevel=.10)
    s.block(side * 5.75, F - .5, 2.0, 3.2, .8, 3.4, bevel=.14)
    s.block(side * 5.75, F + 3.72, 2.0, 3.35, .34, 3.15, bevel=.09)
    s.sun((side * 5.75, F + 2.35, 3.47), (0, 0, 1), .62, .07, 8)
for i, (x, y) in enumerate(((-6.7, 8.9), (-4.9, 8.9))):        # teeth on the tall one
    s.block(x, F + y, 2.0 + .2 * i, .9, .75 - .3 * i, 2.5, yaw=.04, bevel=.1)
gate_house(s, 1.8, 3.05, 7, 2.67, 2.12, 11)
for i in range(5):                                             # one line of cover stones over the arch, the right end has fallen
    s.block(-3.5 + i * 1.5, F + 5.72, 1.8, 1.46, .62, 2.3, yaw=R.gauss(0, .015), roll=.0 if i < 4 else .05, bevel=.1)
for i in range(3):
    s.block(-3.2 + i * 1.42, F + 6.36, 1.8, 1.38, .5 + .42 * (i == 1), 1.9, yaw=R.gauss(0, .02), bevel=.1)
for x, h in ((-15.4, 3.0), (-10.2, 2.4), (9.6, 3.4), (15.9, 2.3)):
    for k in range(int(h / .7)):
        s.block(x, .9 + k * .7, 2.95, 1.25 - k * .07, .68, .95 - k * .1, yaw=R.gauss(0, .02), bevel=.1)
for k in range(3):
    for i in range(5):
        s.block(-2.6 + i * 1.3, F - .55, 3.35 + k * .85, 1.26, .42 + (2 - k) * .075, .86, yaw=R.gauss(0, .02), bevel=.06)

# ---------------------------------------------------------------- antechamber
s.wall(-5.4, .9, -5.4, -10.4, ragged([(0, 5.8), (.3, 4.6), (.6, 3.0), (.8, 2.6), (1, 2.2)], 3), 1.3, .9)
s.wall(5.4, -10.4, 5.4, .9, ragged([(0, 2.2), (.25, 2.6), (.5, 3.5), (.8, 5.0), (1, 5.6)], 4), 1.3, .9)

# ---------------------------------------------------------------- the court ring, with window openings towards the temple
for i in range(44):
    a0, a1 = math.tau * i / 44, math.tau * (i + 1) / 44
    mid = (a0 + a1) / 2
    n = from_north(mid)
    if n < .27 or n > math.pi - .30:
        continue
    high = F + max(1.0, (5.6 - 2.9 * min(1, n / 1.5) + (1.7 if n > 2.7 else 0)) * .78 + noise.noise((mid * 2.1, 5, 0)) * 1.5)
    (ax, az), (bx, bz) = ring_point(a0, 14.0), ring_point(a1, 14.0)
    s.wall(ax, az, bx, bz, lambda t, h=high, m=mid: h + noise.noise((m * 9 + t * 3, 2, 0)) * .7, 1.35, .9, 1.05, .74,
           skip=lambda t, y, n=n: .46 < n < .60 and F + 1.4 < y < F + 3.2)
for i in range(60):
    a = math.tau * (i + .5) / 60
    if .25 < from_north(a) < math.pi - .30:
        x, z = ring_point(a, 13.28)
        s.block(x, F - .35, z, 1.36, .72, .52, yaw=-a, bevel=.09)
for side in (-1, 1):
    for k in range(3 if side < 0 else 2):
        s.block(side * 4.15, F - .3 + k * .74, -11.1, 1.4, .72, 1.5, yaw=R.gauss(0, .02), bevel=.11)

# ---------------------------------------------------------------- far gate house and lookout
gate_house(s, -36, 3.55, 8, 3.22, 2.62, 13)
for k in range(2):
    w, n, x = (8.6, 7, 0) if k == 0 else (3.4, 3, 2.0)
    for i in range(n):
        s.block(x - w / 2 + (i + .5) * w / n, F + 6.82 + k * .7, -36, w / n - .04, .68, 2.3, yaw=R.gauss(0, .02), bevel=.1)
for side in (-1, 1):
    s.wall(side * 3.2, -37.2, side * 4.6, -39.2, ragged([(0, F + 2.4), (1, F + 1.0)], 6), .9, .9, .9, .6)
for i in (0, 1, 2, 6, 7, 8):
    a = -1.2 + .3 * i
    s.block(7.3 * math.sin(a), F - .3, -44 - 7.3 * math.cos(a), 1.5, R.uniform(.7, 1.3), .7, yaw=-a, bevel=.1)
for k, z in enumerate((-52.4, -54.0)):  # what is left of the bridge to the temple
    for i in range(3):
        s.block(-1.5 + i * 1.5 + k * .2, F - .55 - k * .1, z, 1.45, .55 - k * .2, 1.5, yaw=R.gauss(0, .03), tilt=-.04 * k, bevel=.1)
s.done()

# ---------------------------------------------------------------- floors
s = Stone('floor')
for ring in range(1, 9):
    r0, r1 = ring * 1.48, ring * 1.48 + 1.44
    n = max(6, round(math.pi * (r0 + r1) / 1.9))
    for i in range(n):
        if ring > 3 and R.random() < .07:
            continue
        a = math.tau * (i + (ring % 2) * .5) / n
        x, z = ring_point(a, (r0 + r1) / 2)
        s.block(x, F - .34 + R.gauss(0, .014), z, math.pi * (r0 + r1) / n - .05, .36, r1 - r0 - .05, yaw=-a, tilt=R.gauss(0, .006), bevel=.045, rough=.015)
s.drum(0, F - .34, -23, 1.42, .38, 24, bevel=.05, rough=.01, tint=.8)
for row in range(8):
    for i in range(6):
        if R.random() > .1:
            s.block(-3.85 + i * 1.54, F - .34 + R.gauss(0, .016), -.4 - row * 1.42, 1.5, .36, 1.38, yaw=R.gauss(0, .015), bevel=.045, rough=.015)
for row in range(9):
    for i in range(3):
        s.block(-1.65 + i * 1.65, F - .34 + R.gauss(0, .02), -36.4 - row * 1.5, 1.6, .36, 1.46, yaw=R.gauss(0, .02), bevel=.05, rough=.015)
s.sun((0, F + .035, -23), (0, 1, 0), 6.1, .035, 24, up=(0, 0, -1))
s.ring((0, F + .03, -23), (0, 1, 0), 6.6, 6.78, .035, n=72, up=(0, 0, -1))
s.done()

# ---------------------------------------------------------------- pillars, each broken in its own way, and fallen stones
for i, (x, z, drums) in enumerate(((-7, -16.6, 3), (7, -16.6, 5), (-7, -29.4, 6), (7, -29.4, 4))):
    s = Stone(f'pillar{i}', (x, F, z))
    s.block(x, F - .3, z, 1.9, .55, 1.9, bevel=.1)
    s.drum(x, F + .25, z, .86, .28, 16, top=.74, rough=.02)
    for k in range(drums):
        s.drum(x + R.gauss(0, .015), F + .53 + k * .82, z + R.gauss(0, .015), .70 - k * .012, .80, 20, rough=.02, lean=(R.gauss(0, .012), R.gauss(0, .012)), flutes=True)
    s.ring((x, F + 1.36, z), (0, 1, 0), .67, .78, .05, n=24, up=(0, 0, -1))
    if drums > 5:
        s.drum(x, F + .53 + drums * .82, z, .72, .34, 16, top=.95, rough=.02)
        s.block(x, F + .87 + drums * .82, z, 1.95, .4, 1.95, bevel=.1, yaw=.06)
    else:
        s.drum(x, F + .5 + drums * .82, z, .62, .3, 9, top=.3, rough=.12, lean=(.2, .1))
    s.done()
s = Stone('rubble')
for x, z, n in ((-9.6, -17.6, 3), (10.2, -19.4, 2), (10.0, -27.6, 4), (-10.6, -26.4, 2), (-8, 5.4, 3), (9.4, 5.2, 4), (-14, 4.6, 4), (-3.9, -8.8, 1), (4.0, -1.6, 1)):
    for k in range(n):
        a, d = R.random() * 6.28, .25 + k * .42 if abs(x) > 5 else 0
        s.block(x + math.sin(a) * d, F - .22, z + math.cos(a) * d, R.uniform(.5, 1.0), R.uniform(.35, .65), R.uniform(.5, .9), yaw=R.random() * 3, tilt=R.gauss(0, .2), bevel=.1, rough=.08)
s.drum(11.2, F - .1, -24.3, .6, 1.3, 18, rough=.03, lean=(1.5, .3), flutes=True)
s.done()

# ---------------------------------------------------------------- doors
s = Stone('door_front', (0, F, 1.8))
for k in range(6):
    s.block(0, F - .1 + k * .78, 1.8, 4.16 if k < 4 else (3.9, 2.9)[k - 4], .775, .86, bevel=.05, rough=.02, tint=.35 + .1 * (k % 2))
for z, n in ((2.25, 1), (1.35, -1)):
    s.sun((0, F + 1.5, z), (0, 0, n), 1.62, .09, 16)
s.ring((0, F + 1.5, 2.25), (0, 0, 1), 1.78, 1.90, .07, glow=.6)
s.waves(-1.9, 1.9, F + 3.75, 2.25, .3)
s.done()
s = Stone('door_far', (0, F, -36))
for k in range(7):
    s.block(0, F - .1 + k * .8, -36, 5.16 if k < 5 else (4.6, 3.2)[k - 5], .795, .9, bevel=.05, rough=.02, tint=.35 + .1 * (k % 2))
s.sun((0, F + 2.6, -35.53), (0, 0, 1), 2.0, .09, 16)
s.ring((0, F + 2.6, -35.53), (0, 0, 1), 2.18, 2.32, .07, glow=.6)
s.done()
s = Stone('door_court', (0, F, -11.2))
for i in range(6):
    x = -2.9 + i * 1.16
    s.block(x, F - .3, -11.2, 1.02, 2.7 + (i % 2) * .35, .74, bevel=.16, rough=.03)
    for z, n in ((-10.83, 1), (-11.57, -1)):
        s.ray((x, F + 1.5, z), (0, 0, n), 0, -.7, .8, .09, .03, .05)
s.done()

# ---------------------------------------------------------------- things of light
s = Stone('source')
s.drum(0, -.4, 0, .86, .62, 12, top=.74)
s.drum(0, .2, 0, .5, .34, 10, top=.42)
for i in range(4):
    c, d = math.sin(math.tau * i / 4 + .78), math.cos(math.tau * i / 4 + .78)
    s.tube([(c * .34, .4, d * .34), (c * .62, .85, d * .62), (c * .56, 1.4, d * .56), (c * .25, 1.82, d * .25)], [.13, .12, .10, .04], 7, rough=.03)
s.ring((0, .24, 0), (0, 1, 0), .56, .68, .05, n=24, up=(0, 0, -1))
s.done()
s = Stone('crystal')
s.tube([(0, -.62, 0), (0, -.25, 0), (0, .25, 0), (0, .62, 0)], [.01, .28, .28, .01], 6, tint=.9, glow=1)
s.done(False)
s = Stone('mirror_base')
s.drum(0, -.4, 0, .72, .62, 12, top=.62)
s.drum(0, .2, 0, .34, .26, 10, top=.28)
s.ring((0, .225, 0), (0, 1, 0), .44, .56, .05, n=24, up=(0, 0, -1))
s.done()
s = Stone('mirror_head')
s.drum(0, -.85, 0, .2, .3, 10)
for side in (-1, 1):
    s.tube([(0, -.62, -.02), (side * .5, -.5, -.02), (side * .74, 0, -.02), (side * .56, .5, -.02), (side * .12, .80, -.02)], [.11, .13, .14, .12, .05], 8, rough=.02)
s.ring((0, 0, -.06), (0, 0, -1), .0, .58, .09, n=20, glow=0, tint=.2)
for i in range(6):
    s.ray((0, 0, -.14), (0, 0, -1), i * math.pi / 3, .12, .46, .05, .02, .04, 0)
s.done()
s = Stone('mirror_face')
s.ring((0, 0, .02), (0, 0, 1), .0, .58, .035, n=28)
s.done()

# ---------------------------------------------------------------- chests
for name, k in (('chest', 1.), ('bigchest', 1.35)):
    s = Stone(f'{name}_base')
    s.block(0, 0, 0, 1.24 * k, .58 * k, .8 * k, bevel=.07, rough=.015, tint=.2)
    for x in (-.5, .5):
        s.block(x * k, -.02, 0, .14 * k, .63 * k, .88 * k, bevel=.03, rough=0, tint=1)
    s.ring((0, .33 * k, .41 * k), (0, 0, 1), .07 * k, .13 * k, .04, n=16)
    s.done()
    s = Stone(f'{name}_lid')                              # hinge at the origin, the lid reaches towards +z
    n = 6
    for x, w, r, tint in ((0, 1.20, .40, .25), (-.5, .15, .45, 1), (.5, .15, .45, 1), (0, .15, .45, 1)):
        for j in range(n):
            a = math.pi * (j + .5) / n
            s.block(x * k, math.sin(a) * (r - .04) * .86 * k - .04 * k, (.40 + math.cos(a) * (r - .04)) * k, w * k, .085 * k, (math.pi * r / n + .03) * k,
                    tilt=math.pi / 2 - a, bevel=.015, rough=0, tint=tint)
    for x in (-.57, .57):
        s.block(x * k, -.03 * k, .40 * k, .05 * k, .30 * k, .62 * k, bevel=.02, rough=0, tint=.25)
    s.done()


# ---------------------------------------------------------------- the Warden: parts, each with its joint at the origin
def part(name):
    return Stone('w_' + name)


s = part('hips')
s.block(0, -.3, 0, 1.15, .5, .85, bevel=.13, cuts=1, rough=.06)
s.block(0, -.62, .02, .62, .45, .7, bevel=.1)
s.done()
s = part('chest')
s.block(0, 0, 0, 1.35, .52, .95, bevel=.15, cuts=1, rough=.06)
for side in (-1, 1):
    s.block(side * .66, .42, -.02, .62, 1.08, 1.12, roll=side * .10, bevel=.16, cuts=1, rough=.06)
    s.block(side * .34, 1.08, .06, .62, .52, 1.06, roll=side * .22, bevel=.12)
    s.ring((side * .70, .95, .57), (0, 0, 1), .13, .20, .05, n=16)
    s.ray((side * .70, .95, .57), (0, 0, 1), math.pi, .26, .56, .04, .02, .05)
s.block(0, .46, -.42, .9, 1.0, .5, bevel=.12)
s.block(0, 1.2, -.12, .92, .5, .9, bevel=.14)
for i in range(3):
    s.block(-.3 + i * .3, .50, .47, .10, .64, .12, bevel=.03, rough=0, tint=.1)
s.done()
s = part('core')
s.ball(0, 0, 0, .34)
s.done()
s = part('head')
s.block(0, -.1, .06, .62, .66, .66, bevel=.12, cuts=1, rough=.04)
s.block(0, .42, .02, .8, .26, .84, bevel=.08)
s.block(0, .66, -.04, .5, .22, .56, bevel=.07)
for side in (-1, 1):
    s.block(side * .17, .18, .385, .17, .085, .05, bevel=.01, rough=0, glow=1)
s.ray((0, .56, .46), (0, 0, 1), 0, -.12, .20, .05, .02, .04)
s.done()
for side, tag in ((-1, 'r'), (1, 'l')):
    s = part('upper_' + tag)
    s.block(side * .12, -.36, 0, .86, .78, .92, bevel=.17, cuts=1, rough=.07)
    s.block(side * .16, .34, 0, .62, .2, .7, bevel=.08)
    s.drum(side * .12, -.92, 0, .24, .62, 10)
    s.done()
    s = part('fore_' + tag)
    s.block(0, -.78, 0, .68, .80, .72, bevel=.14, cuts=1, rough=.06)
    s.block(0, -1.0, .02, .82, .26, .88, bevel=.08)
    s.block(0, -1.62, .05, .80, .64, .86, bevel=.17, cuts=1, rough=.07)
    s.ring((side * .345, -.4, 0), (side, 0, 0), .13, .20, .05, n=16)
    s.done()
    s = part('leg_' + tag)
    s.block(0, -.62, 0, .56, .66, .62, bevel=.12, cuts=1)
    s.block(0, -1.24, .08, .74, .62, .92, bevel=.13, cuts=1, rough=.06)
    s.done()

# ---------------------------------------------------------------- the tusker: stone back, root legs
s = Stone('t_body')
s.rock(0, 0, -.06, .56, .50, .78, 3, .5, .3)
for i in range(7):
    s.block(R.gauss(0, .04), .36 - abs(i - 2) * .045, .52 - i * .20, .20 - i * .012, .40 - i * .03, .17, tilt=.5, roll=R.gauss(0, .12), bevel=.05, rough=.04, tint=.75)
for side in (-1, 1):
    for i in range(3):
        s.tube([(side * .3, -.1 + i * .1, .46 - i * .4), (side * .58, .16 + i * .03, .22 - i * .4), (side * .50, -.26, -.06 - i * .34)], [.075, .07, .03], 6, tint=0, rough=.04)
s.tube([(0, .1, -.78), (0, .28, -.98), (.06, .18, -1.16)], [.07, .05, .015], 6, tint=0)
s.done()
s = Stone('t_head')
s.rock(0, -.02, .22, .40, .36, .46, 3, .4, .45)
s.block(0, -.26, .54, .40, .28, .30, bevel=.08, tint=.2)
for side in (-1, 1):
    s.tube([(side * .20, -.18, .54), (side * .38, -.12, .78), (side * .40, .10, .96), (side * .30, .30, 1.0)], [.095, .085, .06, .015], 8, tint=1)
    s.block(side * .19, .06, .60, .12, .07, .06, bevel=.01, rough=0, glow=1)
    s.block(side * .34, .2, .05, .12, .34, .2, roll=side * .6, tilt=.3, bevel=.04, tint=.1)
s.done()
s = Stone('t_leg')
s.tube([(0, .06, 0), (.02, -.16, .04), (0, -.36, -.02), (0, -.50, .03)], [.17, .13, .12, .16], 8, tint=0, rough=.04)
s.done()

# ---------------------------------------------------------------- blades and the raider's mask
s = Stone('r_blade')
s.tube([(0, -.16, 0), (0, .16, 0)], [.045, .04], 8, tint=0)
s.block(0, .14, 0, .34, .08, .12, bevel=.02, rough=0, tint=.2)
s.blade([(0, .2, .10, .035), (.03, .55, .11, .035), (.10, .9, .12, .03), (.24, 1.16, .07, .02), (.36, 1.30, .004, .004)], .95)
s.done(False)
s = Stone('r_mask')
for i in range(5):
    a = -1.0 + i * .5
    s.block(math.sin(a) * .43, .50 - abs(a) * .05, math.cos(a) * .36 + .02, .25, .30 + .1 * (i % 2), .12, yaw=a, tilt=-.15, bevel=.04, rough=.02)
s.ring((0, .64, .46), (0, 0, 1), .05, .10, .04, n=12)
s.done()
s = Stone('h_blade')
s.tube([(0, -.17, 0), (0, .13, 0)], [.04, .035], 8, tint=0)
s.drum(0, -.26, 0, .06, .09, 10, tint=1, bevel=.02, rough=0)
s.block(0, .12, 0, .40, .075, .12, bevel=.03, rough=0, tint=1)
s.blade([(0, .18, .085, .028), (0, .5, .085, .028), (0, .86, .105, .026), (0, 1.08, .075, .02), (0, 1.24, .004, .004)], .9, 1)
s.done(False)

# ---------------------------------------------------------------- stones of the meadow
for name, shape in (('boulder0', (1.5, 1.15, 1.35)), ('boulder1', (1.2, .95, 1.4))):
    s = Stone(name)
    s.rock(0, .25, 0, *shape, 4, .5)
    s.rock(shape[0] * .8, -.05, .5, .55, .42, .5, 3, .5)
    s.done()
s = Stone('menhir0')
s.block(0, -.6, 0, 1.35, 3.9, .95, cuts=3, bevel=.2, rough=.16, roll=.05)
s.sun((.02, 2.1, .50), (0, 0, 1), .44, .07, 8)
s.done()
s = Stone('menhir1')
s.block(0, -.6, 0, 1.6, 2.7, 1.05, cuts=3, bevel=.22, rough=.18, roll=-.09)
s.done()

# ---------------------------------------------------------------- the temple, about 28 units high, origin at its foot
WINGS = [(math.tau * i / 3 + math.pi / 3, (27, 22, 24)[i]) for i in range(3)]
s = Stone('temple')
for k in range(5):
    r = 15 - k * 1.7
    for i in range(20):
        a = math.tau * (i + k * .5) / 20
        s.block(math.sin(a) * (r - .9), k * 1.0 - 1, math.cos(a) * (r - .9), math.tau * r / 20 - .1, 2.0, 2.0, yaw=a, bevel=.15, rough=.08)
for i in range(12):
    a = math.tau * (i + .5) / 12
    x, z = math.sin(a) * 6.3, math.cos(a) * 6.3
    s.drum(x, 4.8, z, .62, 6.4, 10, top=.52)
    s.block(x, 11.1, z, 1.5, .6, 1.5, yaw=a, bevel=.1)
    s.block(x, 11.7, z, 3.35, 1.0, 1.8, yaw=a, bevel=.12)
for i in range(1, 14):
    a = math.tau * i / 14
    s.block(math.sin(a) * 4.3, 4.8, math.cos(a) * 4.3, 1.96, 6.6, .9, yaw=a, bevel=.1)
for r, h, y in ((5.6, .9, 12.5), (5.0, 1.1, 13.4), (3.9, 1.1, 14.5), (2.4, .9, 15.6)):
    s.drum(0, y, 0, r, h, 18, top=r - .55, bevel=.15, rough=.05)
for a, top in WINGS:                                           # three horns, each holds a light
    path = [(11.4 - 4.0 * (k / 12) ** 2.2, -1 + (top + 1.2) * k / 12, 1.75 - 1.25 * (k / 12) ** .8) for k in range(13)]
    s.tube([(math.sin(a) * r, y, math.cos(a) * r) for r, y, _ in path], [w for _, _, w in path], 7, tint=.6, rough=.06)
    for k in (2, 5, 8, 11):
        r, y, w = path[k]
        s.drum(math.sin(a) * r, y - .35, math.cos(a) * r, w * 1.18, .7, 10, bevel=.12, tint=.9)
s.done()
for i, (a, top) in enumerate(WINGS):
    place = (math.sin(a) * 7.2, top + 1.9, math.cos(a) * 7.2)
    s = Stone(f'light{i}', place)
    s.ball(*place, 1.0, 2)
    s.done()

# ---------------------------------------------------------------- ambient occlusion into the vertex colours
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.world = bpy.data.worlds.new('w')
scene.world.light_settings.distance = 2.2
ground = bpy.data.meshes.new('ground')
ground.from_pydata([at(x, 0, z) for x, z in ((-60, 60), (60, 60), (60, -60), (-60, -60))], [], [(0, 1, 2, 3)])
ground = bpy.data.objects.new('ground', ground)
scene.collection.objects.link(ground)
material = bpy.data.materials.new('stone')
for thing in made:
    thing.data.materials.append(material)


def bake(thing, near, floor):
    for other in made:
        other.hide_render = other not in near
    ground.hide_render = floor is None
    ground.location.z = floor or 0
    colors = thing.data.color_attributes['Color'].data
    old = [tuple(c.color) for c in colors]
    bpy.ops.object.select_all(action='DESELECT')
    thing.select_set(True)
    bpy.context.view_layer.objects.active = thing
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    colors = thing.data.color_attributes['Color'].data
    for slot, was in zip(colors, old):
        slot.color = (slot.color[0], was[1], was[2], 1)


court = [t for t in made if t.name in ('ruin', 'floor', 'rubble') or t.name.startswith('pillar')]
for thing in made:
    if thing in court:
        bake(thing, court, F - .05)
    elif thing.name == 'temple':
        scene.world.light_settings.distance = 7
        bake(thing, [thing], 0)
        scene.world.light_settings.distance = 2.2
    elif thing.name.startswith(('source', 'mirror_base', 'boulder', 'menhir', 'chest_base', 'bigchest_base')):
        bake(thing, [thing], 0)
    else:
        bake(thing, [thing], None)
bpy.data.objects.remove(ground)
for thing in made:
    thing.hide_render = False
    thing.data.materials.clear()

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_normals=True, export_texcoords=False,
                          export_materials='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False)
for thing in made:
    print('PART', thing.name, sum(len(p.vertices) - 2 for p in thing.data.polygons))
