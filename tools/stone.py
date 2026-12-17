"""Small stone mason's kit for Blender. Pieces are given in game space (x right, y up, z south)."""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

R = random.Random(7)
made = []


def at(x, y, z):
    """Game space to Blender space."""
    return Vector((x, -z, y))


def across(normal, up):
    """Two directions that span a surface: to its right and up."""
    w = at(*normal).normalized()
    v = at(*up)
    u = v.cross(w).normalized()
    return u, w.cross(u).normalized(), w


class Stone:
    """One mesh under construction. Vertex colour: R = occlusion (baked later), G = tint of the piece, B = glows."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name, self.origin, self.bm = name, Vector(origin), bmesh.new()
        self.color = self.bm.loops.layers.float_color.new('Color')

    def take(self, piece, tint=None, glow=0, rough=0., seed=0):
        tint = R.random() if tint is None else tint
        if rough:
            for v in piece.verts:
                v.co += noise.noise_vector(v.co * 1.7 + Vector((seed, 0, 0))) * rough
        mesh = bpy.data.meshes.new('t')
        piece.to_mesh(mesh)
        piece.free()
        first = len(self.bm.faces)
        self.bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
        self.bm.faces.ensure_lookup_table()
        for face in self.bm.faces[first:]:
            face.smooth = True
            for loop in face.loops:
                loop[self.color] = (1, tint, glow, 1)
        return self

    def block(self, x, y, z, w, h, d, yaw=0., tilt=0., roll=0., bevel=.07, rough=.05, tint=None, glow=0, cuts=0):
        """A worn stone. x, z is its centre, y its foot."""
        piece = bmesh.new()
        bmesh.ops.create_cube(piece, size=1)
        bmesh.ops.scale(piece, vec=(w, d, h), verts=piece.verts)
        if cuts:
            bmesh.ops.subdivide_edges(piece, edges=piece.edges, cuts=cuts, use_grid_fill=True)
        edges = [e for e in piece.edges if e.calc_face_angle(0) > .5]
        bmesh.ops.bevel(piece, geom=edges, offset=min(bevel, w * .3, h * .3, d * .3), segments=1, affect='EDGES', profile=.6)
        turn = Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Y')
        bmesh.ops.transform(piece, matrix=Matrix.Translation(at(x, y + h / 2, z)) @ turn, verts=piece.verts)
        return self.take(piece, tint, glow, rough, R.random() * 50)

    def rock(self, x, y, z, sx, sy, sz, detail=3, rough=.35, tint=None):
        """A boulder cut by a few planes, so that it reads as broken stone and not as a potato."""
        piece = bmesh.new()
        bmesh.ops.create_icosphere(piece, subdivisions=detail, radius=1)
        seed = Vector((R.random() * 99, R.random() * 99, R.random() * 99))
        planes = [(Vector((math.sin(i * 2.4 + seed.x), math.cos(i * 1.7 + seed.y), math.sin(i * 3.1 + seed.z))).normalized(),
                   .74 + .2 * math.sin(i * 5 + seed.x)) for i in range(9)]
        for v in piece.verts:
            n = v.co.normalized()
            k = min([1.] + [reach / n.dot(p) for p, reach in planes if n.dot(p) > .01])
            v.co = n * (k + noise.noise(n * 2.3 + seed) * rough * .35)
        bmesh.ops.transform(piece, matrix=Matrix.Translation(at(x, y, z)) @ Matrix.Diagonal((sx, sz, sy, 1)), verts=piece.verts)
        return self.take(piece, tint)

    def ring(self, center, normal, r0, r1, depth, a0=0., a1=math.tau, n=48, glow=1., tint=.5, up=(0, 1, 0)):
        """A raised flat band, for carvings."""
        c = at(*center)
        u, v, w = across(normal, up)
        closed = abs(a1 - a0 - math.tau) < 1e-4
        edge = min(.4 * (r1 - r0), depth)
        piece = bmesh.new()
        rows = []
        for i in range(n if closed else n + 1):
            a = a0 + (a1 - a0) * i / n
            d = u * math.sin(a) + v * math.cos(a)
            rows.append([piece.verts.new(c + d * r + w * h) for r, h in ((r0, -.02), (r0 + edge, depth), (r1 - edge, depth), (r1, -.02))])
        for i in range(n):
            a, b = rows[i], rows[(i + 1) % len(rows)]
            for k in range(3):
                # The order makes the top face look along the normal.
                piece.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
        piece.normal_update()
        if piece.faces[:][1].normal.dot(w) < 0:
            bmesh.ops.reverse_faces(piece, faces=piece.faces)
        return self.take(piece, tint, glow)

    def ray(self, center, normal, angle, r0, r1, w0, w1, depth, glow=1., up=(0, 1, 0)):
        """One raised tapering ray of a sun."""
        c = at(*center)
        u, v, w = across(normal, up)
        d = u * math.sin(angle) + v * math.cos(angle)
        s = w.cross(d)
        piece = bmesh.new()
        low = [piece.verts.new(c + d * r + s * o - w * .02) for r, o in ((r0, -w0), (r0, w0), (r1, w1), (r1, -w1))]
        top = [piece.verts.new(c + d * (r0 + (r1 - r0) * t) + s * o * .45 + w * depth) for t, o in ((.06, -w0), (.06, w0), (.94, w1), (.94, -w1))]
        faces = [piece.faces.new(top)] + [piece.faces.new((low[i], low[(i + 1) % 4], top[(i + 1) % 4], top[i])) for i in range(4)]
        piece.normal_update()
        if faces[0].normal.dot(w) < 0:
            bmesh.ops.reverse_faces(piece, faces=piece.faces)
        return self.take(piece, .5, glow)

    def tube(self, points, radii, sides=8, tint=.5, glow=0, rough=0.):
        piece = bmesh.new()
        pts = [at(*p) for p in points]
        rows, last = [], None
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            last = d.orthogonal().normalized() if last is None else (last - d * last.dot(d)).normalized()
            v = d.cross(last)
            rows.append([piece.verts.new(p + (last * math.cos(k / sides * math.tau) + v * math.sin(k / sides * math.tau)) * radii[i]) for k in range(sides)])
        for a, b in zip(rows, rows[1:]):
            for k in range(sides):
                piece.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
        piece.faces.new(rows[0][::-1])
        piece.faces.new(rows[-1])
        return self.take(piece, tint, glow, rough)

    def blade(self, rows, tint=.9, glow=0):
        """A flat blade from (x, y, half width, half thickness) sections."""
        piece = bmesh.new()
        rings = [[piece.verts.new(at(*p)) for p in ((x - w, y, 0), (x, y, t), (x + w, y, 0), (x, y, -t))] for x, y, w, t in rows]
        for a, b in zip(rings, rings[1:]):
            for k in range(4):
                piece.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
        piece.faces.new(rings[0])
        piece.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(piece, faces=piece.faces)
        return self.take(piece, tint, glow)

    def drum(self, x, y, z, r, h, sides=14, top=None, bevel=.05, rough=.04, tint=None, lean=(0, 0), flutes=False):
        piece = bmesh.new()
        bmesh.ops.create_cone(piece, cap_ends=True, segments=sides, radius1=r, radius2=r if top is None else top, depth=h)
        if flutes:
            for i, v in enumerate(piece.verts):
                if (i // 2) % 2:
                    v.co.x *= .93
                    v.co.y *= .93
        caps = [e for e in piece.edges if any(len(f.verts) > 4 for f in e.link_faces)]
        bmesh.ops.bevel(piece, geom=caps, offset=bevel, segments=1, affect='EDGES')
        turn = Matrix.Rotation(lean[0], 4, 'X') @ Matrix.Rotation(lean[1], 4, 'Y') @ Matrix.Rotation(R.random() * 6, 4, 'Z')
        bmesh.ops.transform(piece, matrix=Matrix.Translation(at(x, y + h / 2, z)) @ turn, verts=piece.verts)
        return self.take(piece, tint, 0, rough, R.random() * 50)

    def ball(self, x, y, z, r, detail=3, tint=.9, glow=1):
        piece = bmesh.new()
        bmesh.ops.create_icosphere(piece, subdivisions=detail, radius=r)
        bmesh.ops.translate(piece, vec=at(x, y, z), verts=piece.verts)
        return self.take(piece, tint, glow)

    def wall(self, ax, az, bx, bz, top, thick=1.5, foot=1.0, long=1.25, course=.72, skip=None):
        """Courses of separate stones between two points. `top(t)` is the ragged height, `skip(t, y)` leaves holes."""
        length = math.hypot(bx - ax, bz - az)
        yaw = math.atan2(-(bz - az), bx - ax)
        y, row = foot, 0
        highest = max(top(i / 40) for i in range(41))
        while y < highest:
            h = course * R.uniform(.86, 1.14)
            s = -R.uniform(0, .6) if row % 2 else 0
            while s < length:
                w = long * R.uniform(.7, 1.35)
                a, b = max(0, s), min(length, s + w)
                s += w
                t = (a + b) / 2 / length
                if b - a < .25 or y + h * .6 > top(t) or (skip and skip(t, y + h / 2)):
                    continue
                x, z = ax + (bx - ax) * t, az + (bz - az) * t
                loose = max(0, 1 - (top(t) - y - h) / 1.4) * .5
                self.block(x + R.uniform(-1, 1) * .04, y, z + R.uniform(-1, 1) * .05, b - a - .035, h - .03, thick * R.uniform(.9, 1.06),
                           yaw=yaw + R.gauss(0, .015 + loose * .05), roll=R.gauss(0, loose * .05), bevel=R.uniform(.06, .12))
            y += h
            row += 1

    def arch(self, x, z, spring, radius, depth, width, n=11):
        """Wedge stones round a half circle that faces north and south."""
        for i in range(n):
            a = math.pi * (i + .5) / n
            r = radius + width / 2
            piece = bmesh.new()
            bmesh.ops.create_cube(piece, size=1)
            inner, outer = math.pi * radius / n - .04, math.pi * (radius + width) / n - .04
            for v in piece.verts:
                v.co.x *= inner if v.co.z < 0 else outer
                v.co.y *= depth
                v.co.z *= width * (1.12 if i == n // 2 else 1)
            bmesh.ops.bevel(piece, geom=piece.edges[:], offset=.07, segments=1, affect='EDGES')
            turn = Matrix.Translation((-math.cos(a) * r, 0, spring + math.sin(a) * r)) @ Matrix.Rotation(a - math.pi / 2, 4, 'Y')
            bmesh.ops.transform(piece, matrix=Matrix.Translation(at(x, 0, z)) @ turn, verts=piece.verts)
            self.take(piece, None, 0, .035, i)

    def sun(self, center, normal, r, depth=.07, rays=12, up=(0, 1, 0)):
        """The sign of this island: a ring, rays of two lengths, and four wave arcs round them."""
        self.ring(center, normal, r * .30, r * .40, depth, up=up)
        for i in range(rays):
            self.ray(center, normal, math.tau * i / rays, r * .47, r * (.98 if i % 3 == 0 else .70), r * .045, r * .018, depth, 1, up)
        for i in range(4):
            a = math.tau * i / 4 + math.pi / 4
            self.ring(center, normal, r * .80, r * .87, depth, a - .55, a + .55, n=14, up=up)

    def waves(self, x0, x1, y, z, size=.34):
        """A row of curling waves on a wall that faces south."""
        n = max(1, round((x1 - x0) / (size * 2.3)))
        for i in range(n):
            x = x0 + (x1 - x0) * (i + .5) / n
            self.ring((x, y, z), (0, 0, 1), size * .62, size * .85, .05, -2.2, 1.9, n=14)
            self.ring((x + size * .28, y - size * .12, z), (0, 0, 1), size * .16, size * .36, .05, -2.4, 1.6, n=9)

    def done(self, weighted=True):
        ox = at(*self.origin)
        bmesh.ops.translate(self.bm, vec=-ox, verts=self.bm.verts)
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        mesh.color_attributes.active_color_index = 0
        mesh.color_attributes.render_color_index = 0
        thing = bpy.data.objects.new(self.name, mesh)
        thing.location = ox
        bpy.context.scene.collection.objects.link(thing)
        if weighted:
            modifier = thing.modifiers.new('n', 'WEIGHTED_NORMAL')
            modifier.weight = 80
        made.append(thing)


def ragged(points, seed=0):
    """A height profile through (t, height) points with small teeth."""
    def top(t):
        for (a, ha), (b, hb) in zip(points, points[1:]):
            if t <= b:
                return ha + (hb - ha) * (t - a) / (b - a) + noise.noise((t * 14, seed, 0)) * .8
        return points[-1][1]
    return top


def plateau(points):
    """Flat runs joined by short broken slopes."""
    def top(t):
        for (a, ha), (b, hb) in zip(points, points[1:]):
            if t <= b:
                return ha + (hb - ha) * (t - a) / (b - a)
        return points[-1][1]
    return top
