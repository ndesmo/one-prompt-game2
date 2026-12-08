# Builds the Saltwing floatplane: geometry, a painted texture atlas, and a GLB for the game.
# Run inside Blender with REPO set to the repository folder:
#   exec(open(REPO + "/tools/blender/build_plane.py").read(), {"REPO": REPO})
# Blender axes: +Y is the nose, +X the right wing, +Z up. Units are metres.
# Output: public/models/saltwing.glb (textures embedded), working files under .cache/blend/.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Matrix

TEX = 2048
WORK = os.path.join(REPO, ".cache", "blend")
os.makedirs(os.path.join(WORK, "tex"), exist_ok=True)
os.makedirs(os.path.join(REPO, "public", "models"), exist_ok=True)

# ---------------------------------------------------------------- atlas layout
R_FUSE = (0.0, 0.0, 1.0, 0.30)
R_WING = (0.0, 0.30, 1.0, 0.60)
R_FLOAT = (0.0, 0.60, 0.75, 0.78)
R_HSTAB = (0.0, 0.78, 0.5, 0.90)
R_FIN = (0.5, 0.78, 0.75, 0.90)
R_COWL = (0.75, 0.60, 1.0, 0.78)
SWATCH = {  # centre of a flat-colour patch in the atlas
    "cream": (0.79, 0.95), "red": (0.85, 0.95), "alu": (0.91, 0.95), "black": (0.97, 0.95),
    "yellow": (0.79, 0.86), "dark": (0.85, 0.86), "chrome": (0.91, 0.86), "rubber": (0.97, 0.86),
}
MAT_PAINT, MAT_GLASS, MAT_RED, MAT_GREEN, MAT_WHITE = 0, 1, 2, 3, 4


def rect_uv(rect, u, v):
    return (rect[0] + (rect[2] - rect[0]) * u, rect[1] + (rect[3] - rect[1]) * v)


class Part:
    """A mesh under construction."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")

    def loft(self, rings, us, vs, rect=None, swatch=None, caps=(True, True), seam_swatch=None, mat=MAT_PAINT, face_mat=None):
        """rings: list of rings of Vector, all the same length, joined ring to ring.
        us: one u per ring. vs: one v per point plus a final value for the wrap-around."""
        bm, uvl = self.bm, self.uv
        n = len(rings[0])
        verts = [[bm.verts.new(p) for p in ring] for ring in rings]
        sw = SWATCH[swatch] if swatch else None
        ssw = SWATCH[seam_swatch] if seam_swatch else None
        for i in range(len(rings) - 1):
            for j in range(n):
                j2 = (j + 1) % n
                try:
                    f = bm.faces.new((verts[i][j], verts[i + 1][j], verts[i + 1][j2], verts[i][j2]))
                except ValueError:
                    continue
                f.smooth = True
                f.material_index = mat
                corners = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))
                for loop, (ii, jj) in zip(f.loops, corners):
                    if sw:
                        loop[uvl].uv = sw
                    elif ssw and j == n - 1:
                        loop[uvl].uv = ssw
                    else:
                        loop[uvl].uv = rect_uv(rect, us[ii], vs[jj])
                if face_mat:
                    c = f.calc_center_median()
                    m = face_mat(c, 0.5 * (us[i] + us[i + 1]), 0.5 * (vs[j] + vs[j + 1]))
                    if m is not None:
                        f.material_index = m
        for end, ring_i in ((0, 0), (1, len(rings) - 1)):
            if not caps[end]:
                continue
            try:
                f = bm.faces.new(verts[ring_i])
            except ValueError:
                continue
            f.material_index = mat
            cap_uv = sw or ssw or rect_uv(rect, us[ring_i], 0.5)
            for loop in f.loops:
                loop[uvl].uv = cap_uv
        return verts

    def primitive(self, kind, matrix, swatch, mat=MAT_PAINT, **kw):
        bm = self.bm
        if kind == "cyl":
            geom = bmesh.ops.create_cone(bm, cap_ends=True, segments=kw.get("segments", 12), radius1=kw["r"], radius2=kw.get("r2", kw["r"]), depth=kw["depth"], matrix=matrix)
        elif kind == "sphere":
            geom = bmesh.ops.create_uvsphere(bm, u_segments=kw.get("segments", 12), v_segments=kw.get("rings", 8), radius=kw["r"], matrix=matrix)
        elif kind == "box":
            geom = bmesh.ops.create_cube(bm, size=1.0, matrix=matrix @ Matrix.Diagonal((*kw["size"], 1.0)))
        faces = set()
        for v in geom["verts"]:
            for f in v.link_faces:
                faces.add(f)
        for f in faces:
            f.material_index = mat
            f.smooth = kind != "box"
            for loop in f.loops:
                loop[self.uv].uv = SWATCH[swatch]

    def to_object(self, name, materials, pivot=None, parent=None, sharp_deg=38):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        if pivot is not None:
            me.transform(Matrix.Translation(-Vector(pivot)))
        for m in materials:
            me.materials.append(m)
        try:
            me.set_sharp_from_angle(angle=math.radians(sharp_deg))
        except Exception as e:
            print("sharp edges not set:", e)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        if pivot is not None:
            ob.location = Vector(pivot)
        if parent:
            ob.parent = parent
        return ob


def smooth_stations(stations, ys, sigma=0.07):
    """Interpolate station rows (first column is y, descending or ascending) onto ys, lightly smoothed."""
    st = np.array(sorted(stations, key=lambda s: s[0]), dtype=np.float64)
    fine = np.linspace(st[0, 0], st[-1, 0], 800)
    out = []
    k = np.exp(-0.5 * (np.arange(-40, 41) * (fine[1] - fine[0]) / sigma) ** 2)
    k /= k.sum()
    for c in range(1, st.shape[1]):
        lin = np.interp(fine, st[:, 0], st[:, c])
        pad = np.concatenate([np.full(40, lin[0]), lin, np.full(40, lin[-1])])
        sm = np.convolve(pad, k, mode="valid")
        out.append(np.interp(ys, fine, sm))
    return np.array(out).T


def superellipse(hw, hh, zc, n_exp, count):
    """Ring in the xz plane starting at the bottom centre, going up the right (+x) side."""
    pts = []
    for k in range(count):
        th = -math.pi / 2 + 2 * math.pi * k / count
        c, s = math.cos(th), math.sin(th)
        e = 2.0 / n_exp
        pts.append((hw * math.copysign(abs(c) ** e, c), zc + hh * math.copysign(abs(s) ** e, s)))
    return pts


def airfoil(thick, camber, x0=0.0, x1=1.0, m=13, nose_round=False):
    """Section points (xc, t) and their v: upper surface from x1 to x0, then lower from x0 to x1.
    v = 0.5*(1-xc) on top, 0.5 + 0.5*xc underneath, so paint can address chord position."""
    def yt(x):
        return 5 * thick * (0.2969 * math.sqrt(max(x, 0)) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4)
    def yc(x):
        return camber * 4 * x * (1 - x)
    pts, vs = [], []
    for k in range(m):
        f = k / (m - 1)
        x = x1 - (x1 - x0) * (0.5 - 0.5 * math.cos(math.pi * f)) if x0 == 0.0 else x1 - (x1 - x0) * f
        pts.append((x, yc(x) + yt(x)))
        vs.append(0.5 * (1 - x))
    if nose_round:
        pts.append((x0 - 0.5 * (yt(x0) * 2), yc(x0)))
        vs.append(0.5)
    for k in range(m):
        f = k / (m - 1)
        x = x0 + (x1 - x0) * (0.5 - 0.5 * math.cos(math.pi * f)) if x0 == 0.0 else x0 + (x1 - x0) * f
        if k == 0 and x0 == 0.0:
            continue
        pts.append((x, yc(x) - yt(x)))
        vs.append(0.5 + 0.5 * x)
    vs.append(1.0)
    return pts, vs


def strut(part, p0, p1, chord=0.11, thick=0.045, swatch="cream", along=Vector((0, 1, 0))):
    """A streamlined strut between two points; its long section axis points along `along`."""
    p0, p1 = Vector(p0), Vector(p1)
    axis = (p1 - p0).normalized()
    c = (along - axis * along.dot(axis)).normalized()
    t = axis.cross(c)
    ring_shape = [(math.cos(a) * chord * 0.5 * (1.0 if math.cos(a) > 0 else 1.25), math.sin(a) * thick * 0.5) for a in [2 * math.pi * k / 10 for k in range(10)]]
    rings = [[p + c * x + t * y for x, y in ring_shape] for p in (p0, p1)]
    part.loft(rings, [0, 1], [k / 10 for k in range(11)], swatch=swatch)


# ---------------------------------------------------------------- clean scene
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for blk in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
    for d in list(blk):
        if d.users == 0:
            blk.remove(d)

body = Part()

# ---------------------------------------------------------------- fuselage
FUSE_NOSE, FUSE_TAIL = 2.6, -5.0
FUSE = [  # y, half width, top z, bottom z, squareness
    (2.6, 0.58, 0.60, -0.60, 2.0),
    (1.95, 0.63, 0.66, -0.66, 2.3),
    (1.62, 0.64, 0.71, -0.70, 2.7),
    (1.12, 0.63, 1.02, -0.72, 3.2),
    (-0.7, 0.62, 1.02, -0.70, 3.2),
    (-1.5, 0.55, 0.88, -0.60, 2.8),
    (-3.0, 0.36, 0.68, -0.34, 2.3),
    (-4.4, 0.16, 0.54, -0.08, 2.0),
    (-5.0, 0.06, 0.48, 0.10, 2.0),
]
NA = 40
ys = sorted(set(list(np.round(np.linspace(FUSE_NOSE, FUSE_TAIL, 58), 4)) + [1.62, 1.14, 1.08, 0.27, 0.15, -0.65, -0.78, -1.25]), reverse=True)
prm = smooth_stations(FUSE, np.array(ys), sigma=0.06)
rings, us = [], []
for y, (hw, zt, zb, ne) in zip(ys, prm):
    ring = superellipse(hw, (zt - zb) / 2, (zt + zb) / 2, ne, NA)
    rings.append([Vector((x, y, z)) for x, z in ring])
    us.append((FUSE_NOSE - y) / (FUSE_NOSE - FUSE_TAIL))
vsf = [k / NA for k in range(NA + 1)]


def fuse_glass(c, u, v):
    y = c.y
    side = (0.30 < v < 0.425) or (0.575 < v < 0.70)
    if 1.14 < y < 1.62 and 0.30 < v < 0.70:
        return MAT_GLASS  # windshield wraps over the top
    if side and (0.27 < y < 1.08 or -0.65 < y < 0.15):
        return MAT_GLASS  # door windows, with a pillar between
    if -1.25 < y < -0.78 and ((0.31 < v < 0.40) or (0.60 < v < 0.69)):
        return MAT_GLASS  # rear quarter light
    return None


body.loft(rings, us, vsf, rect=R_FUSE, face_mat=fuse_glass)

# ---------------------------------------------------------------- cowl, engine, exhaust
NC = 28
cowl_profile = [(2.42, 0.66), (2.50, 0.71), (2.9, 0.725), (3.22, 0.70), (3.34, 0.63), (3.37, 0.56), (3.33, 0.50), (3.1, 0.48), (2.7, 0.48)]
rings = [[Vector((math.sin(2 * math.pi * k / NC) * r, y, -math.cos(2 * math.pi * k / NC) * r)) for k in range(NC)] for y, r in cowl_profile]
body.loft(rings, [i / (len(cowl_profile) - 1) for i in range(len(cowl_profile))], [k / NC for k in range(NC + 1)], rect=R_COWL, caps=(False, False))
# engine: crankcase and seven cylinders, seen through the open cowl
body.primitive("cyl", Matrix.Translation((0, 2.95, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X"), "dark", r=0.26, depth=0.5, segments=14)
body.primitive("cyl", Matrix.Translation((0, 2.72, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X"), "black", r=0.5, depth=0.04, segments=20)
for k in range(7):
    a = 2 * math.pi * k / 7
    m = Matrix.Rotation(a, 4, "Y") @ Matrix.Translation((0, 3.0, 0.36))
    body.primitive("cyl", m, "alu", r=0.085, depth=0.3, segments=8)
    body.primitive("cyl", m @ Matrix.Translation((0, 0, 0.13)), "dark", r=0.1, depth=0.06, segments=8)
for sx in (-1, 1):
    m = Matrix.Translation((sx * 0.34, 2.25, -0.66)) @ Matrix.Rotation(math.radians(72), 4, "X")
    body.primitive("cyl", m, "dark", r=0.05, depth=0.5, segments=8)

# ---------------------------------------------------------------- wing
SPAN = 11.2
WING_Z, HINGE_Y = 1.09, -0.11
AIL_IN, AIL_OUT, AIL_X0 = 3.0, 5.15, 0.72


def wing_chord(ax):
    return 1.75 if ax < 2.2 else 1.75 - (ax - 2.2) / (SPAN / 2 - 2.2) * 0.42


def wing_frame(x):
    ax = abs(x)
    c = wing_chord(ax)
    tip = max(0.0, (ax - (SPAN / 2 - 0.4)) / 0.4)
    shrink = math.sqrt(max(1e-4, 1 - tip * tip * 0.9))
    le = Vector((x, HINGE_Y + AIL_X0 * c, WING_Z + ax * 0.028))
    return le, c, shrink


def wing_ring(x, x0, x1, nose_round=False, thick=0.135, m=13):
    le, c, shrink = wing_frame(x)
    pts, vs = airfoil(thick * shrink, 0.03, x0, x1, m=m, nose_round=nose_round)
    mid = 0.45
    ring = [Vector((le.x, le.y - (mid + (xc - mid) * shrink) * c, le.z + t * c)) for xc, t in pts]
    return ring, vs


xs = sorted(set([round(v, 4) for v in np.linspace(-SPAN / 2, SPAN / 2, 45)] + [s * v for s in (-1, 1) for v in (AIL_IN - 0.012, AIL_IN + 0.012, AIL_OUT - 0.012, AIL_OUT + 0.012, 5.3, 5.45, 5.55)]))
rings, us = [], []
for x in xs:
    cut = AIL_IN < abs(x) < AIL_OUT
    ring, vsw = wing_ring(x, 0.0, AIL_X0 - 0.006 if cut else 1.0)
    rings.append(ring)
    us.append(x / SPAN + 0.5)
# vs differ between cut and full sections, so loft station pairs separately
for i in range(len(xs) - 1):
    cut = AIL_IN < abs(0.5 * (xs[i] + xs[i + 1])) < AIL_OUT
    r0, v0 = wing_ring(xs[i], 0.0, AIL_X0 - 0.006 if cut else 1.0)
    r1, _ = wing_ring(xs[i + 1], 0.0, AIL_X0 - 0.006 if cut else 1.0)
    body.loft([r0, r1], [us[i], us[i + 1]], v0, rect=R_WING, caps=(i == 0, i == len(xs) - 2), seam_swatch="cream" if cut else None)
# end plates where the aileron bay starts and stops
for s in (-1, 1):
    for xe in (AIL_IN, AIL_OUT):
        r, v = wing_ring(s * xe, AIL_X0 - 0.006, 1.0)
        body.loft([r, [p + Vector((0.001 * s, 0, 0)) for p in r]], [0, 1], v, swatch="cream")

ailerons = {}
for s, nm in ((-1, "AileronL"), (1, "AileronR")):
    p = Part()
    axs = [AIL_IN + 0.02, AIL_IN + 0.7, AIL_IN + 1.4, AIL_OUT - 0.02]
    rs, uu, vv = [], [], None
    for ax in axs:
        r, vv = wing_ring(s * ax, AIL_X0 + 0.004, 1.0, nose_round=True, m=7)
        rs.append(r)
        uu.append(s * ax / SPAN + 0.5)
    p.loft(rs, uu, vv, rect=R_WING, seam_swatch="cream")
    le, c, _ = wing_frame(s * (AIL_IN + AIL_OUT) / 2)
    ailerons[nm] = (p, (le.x, HINGE_Y, le.z + 0.02))

# wing struts (a V each side) and the jury strut
for s in (-1, 1):
    foot = (s * 0.6, 0.45, -0.58)
    for wy in (0.62, -0.02):
        le, c, _ = wing_frame(s * 3.0)
        strut(body, foot, (s * 3.0, wy, le.z - 0.06), chord=0.16, thick=0.055)
    strut(body, (s * 1.9, 0.55, 0.62), (s * 1.9, 0.56, 1.05), chord=0.06, thick=0.03)

# ---------------------------------------------------------------- tail
HS_SPAN, HS_Z, HS_HINGE, EL_X0 = 3.9, 0.40, -4.93, 0.60


def hs_frame(x):
    ax = abs(x)
    c = 1.15 - ax / (HS_SPAN / 2) * 0.33
    tip = max(0.0, (ax - (HS_SPAN / 2 - 0.25)) / 0.25)
    return Vector((x, HS_HINGE + EL_X0 * c, HS_Z)), c, math.sqrt(max(1e-4, 1 - tip * tip * 0.9))


def hs_ring(x, x0, x1, nose_round=False, m=9):
    le, c, shrink = hs_frame(x)
    pts, vs = airfoil(0.085 * shrink, 0.0, x0, x1, m=m, nose_round=nose_round)
    return [Vector((le.x, le.y - (0.45 + (xc - 0.45) * shrink) * c, le.z + t * c)) for xc, t in pts], vs


hxs = sorted(set([round(v, 4) for v in np.linspace(-HS_SPAN / 2, HS_SPAN / 2, 17)] + [s * v for s in (-1, 1) for v in (1.8, 1.9)]))
rs, uu = [], []
for x in hxs:
    r, hv = hs_ring(x, 0.0, EL_X0 - 0.008)
    rs.append(r)
    uu.append(x / HS_SPAN + 0.5)
body.loft(rs, uu, hv, rect=R_HSTAB, seam_swatch="cream")
elev = Part()
for s in (-1, 1):
    rs, uu = [], []
    for ax in (0.1, 0.7, 1.3, 1.75, 1.9, HS_SPAN / 2):
        r, ev = hs_ring(s * ax, EL_X0 + 0.006, 1.0, nose_round=True, m=6)
        rs.append(r)
        uu.append(s * ax / HS_SPAN + 0.5)
    elev.loft(rs, uu, ev, rect=R_HSTAB, seam_swatch="cream")

FIN_Z0, FIN_Z1, FIN_HINGE, RUD_X0 = 0.42, 2.02, -4.98, 0.58


def fin_ring(z, x0, x1, nose_round=False, m=9):
    f = (z - FIN_Z0) / (FIN_Z1 - FIN_Z0)
    fc = max(f, 0.0)
    c = 1.62 - fc * 0.78
    tip = max(0.0, (f - 0.86) / 0.14)
    shrink = math.sqrt(max(1e-4, 1 - tip * tip * 0.9))
    pts, vs = airfoil(0.075 * shrink, 0.0, x0, x1, m=m, nose_round=nose_round)
    le_y = FIN_HINGE + RUD_X0 * c
    return [Vector((t * c, le_y - (0.5 + (xc - 0.5) * shrink) * c, z)) for xc, t in pts], vs, f


rs, uu = [], []
for z in np.linspace(FIN_Z0, FIN_Z1, 12):
    r, fv, f = fin_ring(z, 0.0, RUD_X0 - 0.008)
    rs.append(r)
    uu.append(f)
body.loft(rs, uu, fv, rect=R_FIN, seam_swatch="red")
rud = Part()
rs, uu = [], []
for z in np.linspace(0.14, FIN_Z1, 13):
    r, rv, f = fin_ring(z, RUD_X0 + 0.006, 1.0, nose_round=True, m=6)
    if z < FIN_Z0:  # the rudder runs below the fin and tucks in
        k = (FIN_Z0 - z) / (FIN_Z0 - 0.14)
        r = [Vector((p.x, FIN_HINGE + (p.y - FIN_HINGE) * (1 - 0.45 * k * k), p.z)) for p in r]
    rs.append(r)
    uu.append(max(f, -0.2) * 0.85 + 0.15)
rud.loft(rs, uu, rv, rect=R_FIN, seam_swatch="red")
rud.primitive("sphere", Matrix.Translation((0, -5.55, 1.0)), "red", mat=MAT_WHITE, r=0.04, segments=8, rings=6)  # tail light
# dorsal fillet from the cabin roof line into the fin
strut(body, (0, -3.2, 0.62), (0, -4.15, 0.82), chord=0.5, thick=0.05, swatch="red", along=Vector((0, 0, 1)))

# ---------------------------------------------------------------- floats and their struts
FLOAT_X = 1.42
FLOAT_A = [  # y, half width, deck z, chine z, keel z  (bow to step)
    (3.35, 0.03, -1.47, -1.50, -1.54), (3.1, 0.2, -1.48, -1.60, -1.76), (2.5, 0.34, -1.52, -1.76, -2.06),
    (1.4, 0.40, -1.55, -1.88, -2.24), (0.16, 0.40, -1.55, -1.90, -2.26),
]
FLOAT_B = [  # step to stern
    (0.12, 0.39, -1.55, -1.83, -2.15), (-1.4, 0.33, -1.56, -1.73, -1.94), (-2.7, 0.19, -1.57, -1.63, -1.72), (-3.15, 0.05, -1.58, -1.60, -1.63),
]


def float_ring(sx, y, hw, deck, chine, keel):
    half = [(0.0, keel), (hw * 0.36, keel + (chine - keel) * 0.42), (hw * 0.74, keel + (chine - keel) * 0.82), (hw, chine),
            (hw * 1.0, (chine + deck) / 2), (hw * 0.93, deck - 0.02), (hw * 0.55, deck + 0.035), (0.0, deck + 0.05)]
    pts = half + [(-x, z) for x, z in reversed(half[1:-1])]
    return [Vector((sx + x, y, z)) for x, z in pts]


FLOAT_V = [0.0, 0.07, 0.14, 0.2, 0.27, 0.34, 0.42, 0.5, 0.58, 0.66, 0.73, 0.8, 0.86, 0.93, 1.0]
for sx in (-FLOAT_X, FLOAT_X):
    for sect, first in ((FLOAT_A, True), (FLOAT_B, False)):
        fy = np.linspace(sect[0][0], sect[-1][0], 22 if first else 18)
        pr = smooth_stations(sect, fy, sigma=0.12)
        rs = [float_ring(sx, y, *p) for y, p in zip(fy, pr)]
        uu = [(3.35 - y) / 6.5 for y in fy]
        body.loft(rs, uu, FLOAT_V, rect=R_FLOAT, caps=(first, not first))
    # the step face
    a = float_ring(sx, 0.16, *FLOAT_A[-1][1:])
    b = float_ring(sx, 0.12, *FLOAT_B[0][1:])
    body.loft([a, b], [0, 1], FLOAT_V, swatch="red", caps=(False, False))
    s = 1 if sx > 0 else -1
    # struts up to the fuselage
    strut(body, (sx, 1.45, -1.52), (s * 0.58, 1.45, -0.56), chord=0.15, thick=0.05)
    strut(body, (sx, -0.75, -1.53), (s * 0.56, -0.75, -0.52), chord=0.15, thick=0.05)
    strut(body, (sx, 1.38, -1.52), (s * 0.56, -0.68, -0.54), chord=0.1, thick=0.04)
    # water rudder, cleats, bumper
    body.primitive("box", Matrix.Translation((sx, -3.26, -1.68)), "alu", size=(0.02, 0.2, 0.24))
    body.primitive("cyl", Matrix.Translation((sx, -3.17, -1.52)), "dark", r=0.02, depth=0.16, segments=6)
    for cy in (2.3, -1.9):
        body.primitive("box", Matrix.Translation((sx, cy, -1.49)), "dark", size=(0.05, 0.16, 0.05))
    body.primitive("sphere", Matrix.Translation((sx, 3.34, -1.5)) @ Matrix.Diagonal((1, 1.2, 1, 1)), "rubber", r=0.06, segments=8, rings=6)
for y in (1.45, -0.75):  # spreader bars
    strut(body, (-FLOAT_X, y, -1.5), (FLOAT_X, y, -1.5), chord=0.13, thick=0.045)
# bracing wires between the floats
for a, b in (((-FLOAT_X, 1.45, -1.5), (FLOAT_X, -0.75, -1.5)), ((FLOAT_X, 1.45, -1.5), (-FLOAT_X, -0.75, -1.5))):
    strut(body, a, b, chord=0.012, thick=0.012, swatch="dark")

# ---------------------------------------------------------------- small details
body.primitive("cyl", Matrix.Translation((-3.4, 1.05, 1.1)) @ Matrix.Rotation(math.pi / 2, 4, "X"), "alu", r=0.012, depth=0.5, segments=6)  # pitot
body.primitive("cyl", Matrix.Translation((0, -0.2, 1.42)), "dark", r=0.012, depth=0.5, segments=6)  # aerial mast
strut(body, (0, -0.2, 1.66), (0, -4.6, 2.0), chord=0.006, thick=0.006, swatch="dark")  # aerial wire
body.primitive("sphere", Matrix.Translation((0, -0.9, 1.07)) @ Matrix.Diagonal((1, 1.6, 0.5, 1)), "red", r=0.08, segments=10, rings=6)  # beacon housing
for sx in (-1, 1):
    body.primitive("box", Matrix.Translation((sx * 0.66, 0.35, -0.3)), "dark", size=(0.04, 0.3, 0.03))  # boarding step
# lights
le, c, _ = wing_frame(-SPAN / 2 + 0.06)
body.primitive("sphere", Matrix.Translation((-SPAN / 2 + 0.02, le.y - 0.45 * c + 0.3, le.z)), "red", mat=MAT_RED, r=0.055, segments=8, rings=6)
body.primitive("sphere", Matrix.Translation((SPAN / 2 - 0.02, le.y - 0.45 * c + 0.3, le.z)), "red", mat=MAT_GREEN, r=0.055, segments=8, rings=6)
body.primitive("sphere", Matrix.Translation((0, -0.9, 1.13)), "red", mat=MAT_RED, r=0.05, segments=8, rings=6)
le, c, _ = wing_frame(-2.6)
body.primitive("sphere", Matrix.Translation((-2.6, le.y - 0.02, le.z - 0.01)) @ Matrix.Diagonal((1.6, 0.6, 1, 1)), "red", mat=MAT_WHITE, r=0.06, segments=8, rings=6)

# ---------------------------------------------------------------- propeller
prop = Part()
HUB_Y = 3.42
sp_profile = [(HUB_Y - 0.06, 0.17), (HUB_Y + 0.05, 0.165), (HUB_Y + 0.2, 0.12), (HUB_Y + 0.31, 0.06), (HUB_Y + 0.36, 0.012)]
rs = [[Vector((math.sin(2 * math.pi * k / 16) * r, y, -math.cos(2 * math.pi * k / 16) * r)) for k in range(16)] for y, r in sp_profile]
prop.loft(rs, [0] * len(rs), [0] * 17, swatch="chrome")
for b in range(3):
    rot = Matrix.Rotation(2 * math.pi * b / 3, 4, "Y")
    rs = []
    stations = np.linspace(0.14, 1.16, 9)
    for r in stations:
        f = (r - 0.14) / 1.02
        chord = 0.1 + 0.12 * math.sin(math.pi * min(f * 1.15, 1.0)) ** 0.8 * (1.0 if f < 0.87 else max(0.25, 1 - (f - 0.87) / 0.13 * 0.75))
        th = 0.045 - 0.032 * f
        tw = math.radians(58 - 42 * f)
        ring = []
        for k in range(8):
            a = 2 * math.pi * k / 8
            cx, cz = math.cos(a) * chord * 0.5, math.sin(a) * th * 0.5
            # section lies in the x/y plane at height r, twisted about the blade axis (z)
            ring.append(rot @ Vector((cx * math.cos(tw) - cz * math.sin(tw), HUB_Y + 0.02 + cx * math.sin(tw) + cz * math.cos(tw), r)))
        rs.append(ring)
    n_black = 7
    prop.loft(rs[: n_black + 1], [0] * (n_black + 1), [0] * 9, swatch="black", caps=(True, False))
    prop.loft(rs[n_black:], [0] * (len(rs) - n_black), [0] * 9, swatch="yellow", caps=(False, True))

# ---------------------------------------------------------------- textures
print("painting textures")
H = W = TEX
col = np.zeros((H, W, 3), np.float32)
rough = np.full((H, W), 0.40, np.float32)
metal = np.zeros((H, W), np.float32)
height = np.zeros((H, W), np.float32)
CREAM = np.array([0.86, 0.81, 0.67], np.float32)
RED = np.array([0.67, 0.09, 0.07], np.float32)
NAVY = np.array([0.09, 0.12, 0.2], np.float32)
ALU = np.array([0.70, 0.71, 0.72], np.float32)
BLACK = np.array([0.03, 0.03, 0.035], np.float32)
GOLD = np.array([0.85, 0.62, 0.2], np.float32)
col[:] = CREAM
rs_ = np.random.RandomState(7)


def noise(shape, scales, seed):
    r = np.random.RandomState(seed)
    out = np.zeros(shape, np.float32)
    amp_sum = 0
    for i, s in enumerate(scales):
        gh, gw = max(2, shape[0] // s + 2), max(2, shape[1] // s + 2)
        g = r.rand(gh, gw).astype(np.float32)
        yy = np.linspace(0, gh - 1.001, shape[0])
        xx = np.linspace(0, gw - 1.001, shape[1])
        y0, x0 = yy.astype(int), xx.astype(int)
        fy, fx = (yy - y0)[:, None], (xx - x0)[None, :]
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        v = (g[y0][:, x0] * (1 - fx) + g[y0][:, x0 + 1] * fx) * (1 - fy) + (g[y0 + 1][:, x0] * (1 - fx) + g[y0 + 1][:, x0 + 1] * fx) * fy
        a = 0.5 ** i
        out += v * a
        amp_sum += a
    return out / amp_sum


class Block:
    """A view onto one rectangle of the atlas, with local coordinates U, V in 0..1 and sizes in pixels."""

    def __init__(self, rect):
        self.x0, self.y0 = int(round(rect[0] * W)), int(round(rect[1] * H))
        self.x1, self.y1 = int(round(rect[2] * W)), int(round(rect[3] * H))
        self.w, self.h = self.x1 - self.x0, self.y1 - self.y0
        self.sl = (slice(self.y0, self.y1), slice(self.x0, self.x1))
        self.U, self.V = np.meshgrid((np.arange(self.w) + 0.5) / self.w, (np.arange(self.h) + 0.5) / self.h)

    def paint(self, mask, colour, amount=1.0):
        m = np.clip(mask.astype(np.float32) * amount, 0, 1)[..., None]
        col[self.sl] = col[self.sl] * (1 - m) + np.asarray(colour, np.float32) * m

    def groove(self, mask, depth=1.0, darken=0.55):
        m = mask.astype(np.float32)
        height[self.sl] -= m * depth
        col[self.sl] *= (1 - m * (1 - darken))[..., None]
        rough[self.sl] += m * 0.2

    def line_u(self, u, px=1.6, v0=0.0, v1=1.0, **kw):
        self.groove((np.abs(self.U - u) * self.w < px) & (self.V >= v0) & (self.V <= v1), **kw)

    def line_v(self, v, px=1.6, u0=0.0, u1=1.0, **kw):
        self.groove((np.abs(self.V - v) * self.h < px) & (self.U >= u0) & (self.U <= u1), **kw)

    def rivets_u(self, u, spacing=11, v0=0.0, v1=1.0, off=5):
        d = np.hypot((self.U - u) * self.w - off, (self.V * self.h) % spacing - spacing / 2)
        m = (d < 2.1) & (self.V >= v0) & (self.V <= v1)
        height[self.sl] += m * 0.7
        col[self.sl] *= (1 - m * 0.1)[..., None]

    def rivets_v(self, v, spacing=11, u0=0.0, u1=1.0, off=5):
        d = np.hypot((self.V - v) * self.h - off, (self.U * self.w) % spacing - spacing / 2)
        m = (d < 2.1) & (self.U >= u0) & (self.U <= u1)
        height[self.sl] += m * 0.7
        col[self.sl] *= (1 - m * 0.1)[..., None]


GLYPHS = {
    "A": [[(0, 0), (2, 6), (4, 0)], [(0.8, 2.2), (3.2, 2.2)]],
    "E": [[(4, 0), (0, 0), (0, 6), (4, 6)], [(0, 3), (3, 3)]],
    "I": [[(2, 0), (2, 6)], [(1, 0), (3, 0)], [(1, 6), (3, 6)]],
    "K": [[(0, 0), (0, 6)], [(4, 6), (0, 2.5)], [(1.4, 3.6), (4, 0)]],
    "L": [[(0, 6), (0, 0), (4, 0)]],
    "M": [[(0, 0), (0, 6), (2, 2.5), (4, 6), (4, 0)]],
    "R": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)], [(2, 3), (4, 0)]],
    "S": [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 4), (1, 3), (3, 3), (4, 2), (4, 1), (3, 0), (1, 0), (0, 1)]],
    "W": [[(0, 6), (1, 0), (2, 4), (3, 0), (4, 6)]],
    "Y": [[(0, 6), (2, 3), (4, 6)], [(2, 3), (2, 0)]],
    "4": [[(3, 0), (3, 6), (0, 2), (4, 2)]],
    "0": [[(1, 0), (0, 1), (0, 5), (1, 6), (3, 6), (4, 5), (4, 1), (3, 0), (1, 0)]],
    "7": [[(0, 6), (4, 6), (1.5, 0)]],
    "-": [[(0.8, 3), (3.2, 3)]],
    " ": [],
}


def text_mask(text, px_h, weight=0.7):
    """Lettering as a mask: strokes with round ends. Returns an array px_h tall, origin bottom-left."""
    s = px_h / 7.4
    adv = 5.6
    w = int(len(text) * adv * s + s * 2)
    yy, xx = np.mgrid[0:px_h, 0:w].astype(np.float32)
    px, py = xx / s - 0.9, yy / s - 0.7
    dist = np.full(px.shape, 99.0, np.float32)
    for i, ch in enumerate(text):
        for stroke in GLYPHS[ch]:
            for (ax, ay), (bx, by) in zip(stroke[:-1], stroke[1:]):
                ax2, bx2 = ax + i * adv, bx + i * adv
                dx, dy = bx2 - ax2, by - ay
                t = np.clip(((px - ax2) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1)
                dist = np.minimum(dist, np.hypot(px - (ax2 + dx * t), py - (ay + dy * t)))
    return np.clip((weight * 0.5 - dist) * s + 0.5, 0, 1)


def resize(mask, new_h, new_w):
    yi = np.clip((np.arange(new_h) + 0.5) / new_h * mask.shape[0], 0, mask.shape[0] - 1).astype(int)
    xi = np.clip((np.arange(new_w) + 0.5) / new_w * mask.shape[1], 0, mask.shape[1] - 1).astype(int)
    return mask[yi][:, xi]


def stamp(block, mask, u, v, colour, flip_u=False, flip_v=False, transpose=False):
    m = mask
    if transpose:
        m = m.T
    if flip_u:
        m = m[:, ::-1]
    if flip_v:
        m = m[::-1, :]
    x = int(u * block.w - m.shape[1] / 2)
    y = int(v * block.h - m.shape[0] / 2)
    x, y = max(0, x), max(0, y)
    m = m[: block.h - y, : block.w - x]
    sub = col[block.sl][y : y + m.shape[0], x : x + m.shape[1]]
    sub[:] = sub * (1 - m[..., None]) + np.asarray(colour, np.float32) * m[..., None]


# --- fuselage: U nose->tail, V around from the belly up the right side (0.25 = right waist, 0.5 = roof, 0.75 = left waist)
B = Block(R_FUSE)
side = np.minimum(np.abs(B.V - 0.25), np.abs(B.V - 0.75))  # 0 at the waist line
belly = np.minimum(B.V, 1 - B.V)                              # 0 on the keel line
sweep = 0.105 + 0.03 * np.clip((B.U - 0.2) / 0.8, 0, 1)      # the red belly rises toward the tail
B.paint(belly < sweep, RED)
B.paint(np.abs(belly - sweep - 0.012) < 0.004, GOLD)
B.paint(np.abs(belly - sweep - 0.030) < 0.008, RED)
B.paint(B.U < 0.035, RED)                                      # behind the cowl
B.paint((B.U > 0.93), RED)                                     # tail cone
name = text_mask("SKERRY MAIL", 96, weight=1.0)
name = resize(name, 46, int(name.shape[1] * 0.93))   # the atlas is twice as dense along the fuselage as around it
stamp(B, name, 0.585, 0.262, NAVY, flip_u=True)               # right side reads tail->nose in U
stamp(B, name, 0.585, 0.738, NAVY, flip_v=True)
for u in (0.035, 0.082, 0.128, 0.19, 0.31, 0.43, 0.52, 0.62, 0.72, 0.82, 0.93):
    B.line_u(u)
    B.rivets_u(u)
for v in (0.105, 0.895, 0.45, 0.55):
    B.line_v(v, u0=0.035)
    B.rivets_v(v, u0=0.035)
for v0, v1 in ((0.13, 0.43), (0.57, 0.87)):                   # doors
    for u in (0.2, 0.305):
        B.line_u(u, px=2.0, v0=v0, v1=v1, darken=0.4)
    B.line_v(v0, px=2.0, u0=0.2, u1=0.305, darken=0.4)
hatch = (np.abs(B.U - 0.5) < 0.035) & (belly < 0.06)          # mail hatch in the belly
B.paint(hatch, CREAM * 0.9)
B.groove((np.abs(np.abs(B.U - 0.5) - 0.035) * B.w < 2) & (belly < 0.06))
B.groove((np.abs(belly - 0.06) * B.h < 2) & (np.abs(B.U - 0.5) < 0.035))
streak = noise((B.h, B.w), [8, 3], 3) * np.clip(1 - B.U / 0.45, 0, 1) * np.clip(1 - belly / 0.2, 0, 1)
col[B.sl] *= (1 - 0.55 * streak ** 1.5)[..., None]
rough[B.sl] += 0.3 * streak

# --- wing: U left tip->right tip, V: 0 trailing edge (top), 0.5 leading edge, 1 trailing edge (underside)
B = Block(R_WING)
tip = np.abs(B.U - 0.5) * 2
top = B.V < 0.5
B.paint(tip > 0.87, RED)
B.paint(np.abs(tip - 0.84) < 0.008, RED)
B.paint((np.abs(B.V - 0.5) < 0.035) & (tip < 0.87), RED)       # leading edge band
B.paint((np.abs(B.V - 0.5) < 0.012), ALU * 0.9)                # worn metal right on the edge
metal[B.sl][np.abs(B.V - 0.5) < 0.012] = 0.9
B.paint(top & (np.abs(tip - 0.085) < 0.018) & (B.V > 0.03) & (B.V < 0.46), BLACK * 2.5)  # walkways by the cabin
rough[B.sl][top & (np.abs(tip - 0.085) < 0.018) & (B.V > 0.03) & (B.V < 0.46)] = 0.95
reg = text_mask("SW-407", int(B.h * 0.26), weight=0.9)
stamp(B, reg, 0.735, 0.235, NAVY)                 # top of the right wing, read from behind
mail = text_mask("MAIL", int(B.h * 0.3), weight=1.0)
stamp(B, mail, 0.27, 0.76, NAVY)                               # under the left wing
for u in np.arange(0.5, 1.0, 0.0415):                         # ribs
    for uu in (u, 1 - u):
        B.rivets_u(uu, spacing=9)
for v in (0.375, 0.2, 0.625, 0.8):                             # spars
    B.line_v(v, px=1.2, darken=0.75)
    B.rivets_v(v, spacing=9)
hinge_v = 0.5 * (1 - AIL_X0)
ail = (tip > AIL_IN / (SPAN / 2)) & (tip < AIL_OUT / (SPAN / 2))
flap = (tip > 0.75 / (SPAN / 2)) & (tip < AIL_IN / (SPAN / 2))
for vv in (hinge_v, 1 - hinge_v):
    B.groove((np.abs(B.V - vv) * B.h < 2.2) & flap, darken=0.3)
for t_edge in (0.75 / (SPAN / 2), AIL_IN / (SPAN / 2), AIL_OUT / (SPAN / 2)):
    B.groove((np.abs(tip - t_edge) * B.w / 2 < 2.0) & ((B.V < hinge_v) | (B.V > 1 - hinge_v)), darken=0.3)
for uc in (0.44, 0.56):                                        # fuel caps
    d = np.hypot((B.U - uc) * B.w, (B.V - 0.3) * B.h)
    B.paint(d < 9, RED)
    B.groove(np.abs(d - 9) < 1.5)

# --- floats: U bow->stern, V around from the keel (0 and 1) to the deck centre (0.5); chine at 0.2 / 0.8
B = Block(R_FLOAT)
keel = np.minimum(B.V, 1 - B.V)
B.paint(keel < 0.2, RED)
B.paint(np.abs(keel - 0.225) < 0.012, NAVY)
B.paint((np.abs(B.V - 0.5) < 0.07) & (B.U > 0.12) & (B.U < 0.8), BLACK * 2.2)   # non-slip deck
rough[B.sl][(np.abs(B.V - 0.5) < 0.07) & (B.U > 0.12) & (B.U < 0.8)] = 0.95
for u in np.arange(0.08, 0.98, 0.075):
    B.line_u(u, px=1.3, darken=0.7)
    B.rivets_u(u, spacing=9)
B.line_v(0.2, px=1.5); B.line_v(0.8, px=1.5)
for uc in (0.25, 0.42, 0.62):                                  # inspection hatches
    d = np.hypot((B.U - uc) * B.w, (B.V - 0.5) * B.h)
    B.paint(d < 13, ALU * 0.8)
    B.groove(np.abs(d - 13) < 1.5)
scuff = noise((B.h, B.w), [5, 2], 11) * np.clip(1 - keel / 0.3, 0, 1)
col[B.sl] *= (1 - 0.35 * scuff)[..., None]
rough[B.sl] += 0.25 * scuff

# --- tailplane: like the wing
B = Block(R_HSTAB)
tip = np.abs(B.U - 0.5) * 2
B.paint(tip > 0.8, RED)
B.paint(np.abs(B.V - 0.5) < 0.03, RED)
for u in np.arange(0.5, 1.0, 0.09):
    for uu in (u, 1 - u):
        B.rivets_u(uu, spacing=9)
B.line_v(0.36, px=1.2, darken=0.75); B.line_v(0.64, px=1.2, darken=0.75)

# --- fin and rudder: U root->tip, V: 0 trailing edge, 0.5 leading edge. Rudder is V < 0.21 and V > 0.79
B = Block(R_FIN)
B.paint(np.ones_like(B.U, bool), RED)
rudder = (B.V < 0.5 * (1 - RUD_X0)) | (B.V > 1 - 0.5 * (1 - RUD_X0))
stripes = (np.floor(B.U * 7) % 2 == 0)
B.paint(rudder & stripes, CREAM)
num = text_mask("407", 120, weight=1.0)
num = resize(num.T, 74, 120)                         # letters stand up the fin (U) and run along the chord (V)
stamp(B, num, 0.5, 0.35, CREAM)
stamp(B, num, 0.5, 0.65, CREAM)
B.line_v(0.36, px=1.2, darken=0.75); B.line_v(0.64, px=1.2, darken=0.75)

# --- cowl: U back->front lip->inside, V around
B = Block(R_COWL)
B.paint(np.ones_like(B.U, bool), RED)
B.paint((B.U > 0.42) & (B.U < 0.6), CREAM)
B.paint(np.abs(B.U - 0.40) < 0.012, GOLD)
B.paint(B.U > 0.66, BLACK * 1.5)
for v in np.arange(0.0, 1.0, 0.25):
    B.line_v(v + 0.125, px=1.5, u1=0.55)
B.rivets_u(0.06, spacing=10); B.line_u(0.3, px=1.2, darken=0.7)

# --- swatches
def swatch(name, colour, r, m):
    cx, cy = SWATCH[name]
    sl = (slice(int((cy - 0.04) * H), int((cy + 0.04) * H)), slice(int((cx - 0.028) * W), int((cx + 0.028) * W)))
    col[sl] = colour; rough[sl] = r; metal[sl] = m; height[sl] = 0
swatch("cream", CREAM, 0.4, 0); swatch("red", RED, 0.4, 0); swatch("alu", ALU, 0.38, 1.0); swatch("black", BLACK, 0.5, 0)
swatch("yellow", np.array([0.9, 0.68, 0.08]), 0.45, 0); swatch("dark", np.array([0.09, 0.09, 0.1]), 0.55, 0.6)
swatch("chrome", np.array([0.85, 0.85, 0.86]), 0.14, 1.0); swatch("rubber", BLACK * 1.3, 0.9, 0)

# --- weathering over everything painted (not the swatches)
paint_area = np.zeros((H, W), bool)
for r in (R_FUSE, R_WING, R_FLOAT, R_HSTAB, R_FIN, R_COWL):
    b = Block(r)
    paint_area[b.sl] = True
grime = noise((H, W), [220, 90, 30, 9], 21)
fine = noise((H, W), [6, 3], 22)
g = np.clip((grime - 0.42) * 2.2, 0, 1)
col[paint_area] *= (1 - 0.16 * g[paint_area])[..., None]
col[paint_area] *= (0.96 + 0.08 * fine[paint_area])[..., None]
rough[paint_area] += 0.16 * g[paint_area] + (fine[paint_area] - 0.5) * 0.08
chips = (noise((H, W), [4, 2], 23) > 0.79) & (noise((H, W), [70, 25], 24) > 0.62) & paint_area
col[chips] = ALU * 0.85
metal[chips] = 1.0
rough[chips] = 0.32
height[chips] -= 0.4
rough = np.clip(rough, 0.08, 1.0)

# normal map from the height field
hb = height.copy()
for _ in range(2):
    hb = (hb + np.roll(hb, 1, 0) + np.roll(hb, -1, 0) + np.roll(hb, 1, 1) + np.roll(hb, -1, 1)) / 5
gx = (np.roll(hb, -1, 1) - np.roll(hb, 1, 1)) * 1.6
gy = (np.roll(hb, -1, 0) - np.roll(hb, 1, 0)) * 1.6
nz = np.ones_like(gx)
ln = np.sqrt(gx * gx + gy * gy + 1)
nrm = np.stack([-gx / ln * 0.5 + 0.5, -gy / ln * 0.5 + 0.5, nz / ln * 0.5 + 0.5], -1)
orm = np.stack([np.ones_like(rough), rough, metal], -1)


def save_image(name, rgb, colorspace):
    img = bpy.data.images.get(name) or bpy.data.images.new(name, W, H, alpha=False)
    rgba = np.ones((H, W, 4), np.float32)
    rgba[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(WORK, "tex", name + ".png")
    img.file_format = "PNG"
    img.save()
    img.colorspace_settings.name = colorspace
    return img


img_col = save_image("saltwing_col", col, "sRGB")
img_orm = save_image("saltwing_orm", orm, "Non-Color")
img_nrm = save_image("saltwing_nrm", nrm, "Non-Color")

# ---------------------------------------------------------------- materials
def principled(name):
    m = bpy.data.materials.get(name)
    if m:
        bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


paint, bsdf = principled("Paint")
nt = paint.node_tree
t_col = nt.nodes.new("ShaderNodeTexImage"); t_col.image = img_col
t_orm = nt.nodes.new("ShaderNodeTexImage"); t_orm.image = img_orm
t_nrm = nt.nodes.new("ShaderNodeTexImage"); t_nrm.image = img_nrm
sep = nt.nodes.new("ShaderNodeSeparateColor")
nmap = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(t_col.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(t_orm.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
nt.links.new(t_nrm.outputs["Color"], nmap.inputs["Color"])
nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

glass, bsdf = principled("Glass")
bsdf.inputs["Base Color"].default_value = (0.012, 0.018, 0.026, 1)
bsdf.inputs["Roughness"].default_value = 0.04
bsdf.inputs["Metallic"].default_value = 0.0


def lamp(name, rgb, strength):
    m, b = principled(name)
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Emission Color"].default_value = (*rgb, 1)
    b.inputs["Emission Strength"].default_value = strength
    return m


mats = [paint, glass, lamp("LampRed", (1, 0.08, 0.05), 6), lamp("LampGreen", (0.1, 1, 0.25), 6), lamp("LampWhite", (1, 0.95, 0.85), 8)]

# ---------------------------------------------------------------- objects
root = bpy.data.objects.new("Saltwing", None)
bpy.context.scene.collection.objects.link(root)
ob_body = body.to_object("Body", mats, parent=root)
ob_prop = prop.to_object("Prop", mats, pivot=(0, HUB_Y, 0), parent=root)
for nm, (p, piv) in ailerons.items():
    p.to_object(nm, mats, pivot=piv, parent=root)
elev.to_object("Elevator", mats, pivot=(0, HS_HINGE, HS_Z), parent=root)
rud.to_object("Rudder", mats, pivot=(0, FIN_HINGE, 1.0), parent=root)

tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
print("triangles:", tris)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, "saltwing.blend"))
out = os.path.join(REPO, "public", "models", "saltwing.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="JPEG", export_jpeg_quality=88, export_yup=True, export_apply=True, export_tangents=False)
print("exported", os.path.getsize(out) // 1024, "kB")
