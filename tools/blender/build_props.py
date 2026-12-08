# Builds everything people have made in the Skerries: the harbour and its lighthouse, the stilt
# village, the mail raft, the trawler, the summit weather station and the cove jetty.
# Run inside Blender with REPO set to the repository folder:
#   exec(open(REPO + "/tools/blender/build_props.py").read(), {"REPO": REPO})
# Writes public/models/props.glb and public/tex/prop_*.jpg (from Poly Haven textures in .cache/tex/props).
# Units are metres, Z up. Local +Y is "inland" for the jetties. Each object's origin is where the game puts it.
import bpy, bmesh, math, os, random
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = os.path.join(REPO, "public", "models", "props.glb")
MATS = ["planks", "plaster", "slate", "iron", "stone", "paint", "glass", "lamp"]
TILE = {"planks": 3.0, "plaster": 4.0, "slate": 3.5, "iron": 2.4, "stone": 5.0, "paint": 1.0, "glass": 1.0, "lamp": 1.0}
TEX = {"planks": "weathered_planks", "plaster": "white_plaster_02", "slate": "roof_slates_02", "iron": "corrugated_iron", "stone": "castle_wall_slates"}


def col(h, k=1.0):
    """sRGB hex -> linear rgb"""
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append((c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4) * k)
    return tuple(out)


WHITE = col("f2efe6"); RED = col("b3261e"); TAR = col("3a342e"); OCHRE = col("d9a441"); BLUE = col("8fb0c4")
GREEN = col("5f8a6a"); WOOD = col("f4ead8"); DARKWOOD = col("a08c78"); STONE = col("f6f0e4"); RUST = col("a5623a")
SLATE = col("8a8f98"); DARK = col("22262b"); MARI = col("e09a1f"); OXIDE = col("7a2d22"); CREAM = col("efe2c4")
WARM = (1.0, 0.72, 0.36); LAMP = (1.0, 0.85, 0.6)


class Builder:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.col = self.bm.loops.layers.float_color.new("Col")
        self.M = Matrix.Identity(4)
        self.stack = []
        self.empties = []

    def push(self, x=0, y=0, z=0, rot=0, m=None):
        self.stack.append(self.M.copy())
        self.M = self.M @ (m if m is not None else Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, "Z"))

    def pop(self):
        self.M = self.stack.pop()

    def empty(self, name, x, y, z):
        self.empties.append((name, self.M @ Vector((x, y, z))))

    def face(self, pts, mat, tint, smooth=False):
        pts = [Vector(p) for p in pts]
        n = Vector((0, 0, 0))
        for i in range(len(pts)):  # Newell
            a, b = pts[i], pts[(i + 1) % len(pts)]
            n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y)))
        if n.length < 1e-9:
            return None
        n.normalize()
        up = Vector((0, 1, 0)) if abs(n.z) > 0.9 else Vector((0, 0, 1))
        ua = up.cross(n).normalized()
        va = n.cross(ua)
        try:
            f = self.bm.faces.new([self.bm.verts.new(self.M @ p) for p in pts])
        except ValueError:
            return None
        f.material_index = MATS.index(mat)
        f.smooth = smooth
        s = 1.0 / TILE[mat]
        for lp, p in zip(f.loops, pts):
            lp[self.uv].uv = (p.dot(ua) * s, p.dot(va) * s)
            lp[self.col] = (tint[0], tint[1], tint[2], 1.0)
        return f

    def box(self, cx, cy, z0, sx, sy, sz, mat, tint, rot=0, top=None):
        self.push(cx, cy, z0, rot)
        x, y = sx / 2, sy / 2
        v = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (-x, -y, sz), (x, -y, sz), (x, y, sz), (-x, y, sz)]
        for idx in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0)):
            self.face([v[i] for i in idx], mat, tint)
        tm, tt = top if top else (mat, tint)
        self.face([v[i] for i in (4, 5, 6, 7)], tm, tt)
        self.pop()

    def cyl(self, x, y, z0, z1, r0, r1, mat, tint, seg=10, caps=True, smooth=True):
        ring = lambda r, z: [(x + math.cos(i / seg * math.tau) * r, y + math.sin(i / seg * math.tau) * r, z) for i in range(seg)]
        a, b = ring(r0, z0), ring(r1, z1)
        for i in range(seg):
            j = (i + 1) % seg
            self.face([a[i], a[j], b[j], b[i]], mat, tint, smooth)
        if caps:
            self.face(b, mat, tint)
            self.face(a[::-1], mat, tint)

    def lathe(self, x, y, profile, seg=16, cap=True):
        """profile: (r, z, mat, tint); each entry colours the band that starts at it"""
        ring = lambda r, z: [(x + math.cos(i / seg * math.tau) * r, y + math.sin(i / seg * math.tau) * r, z) for i in range(seg)]
        for k in range(len(profile) - 1):
            r0, z0, mat, tint = profile[k]
            r1, z1 = profile[k + 1][0], profile[k + 1][1]
            a, b = ring(r0, z0), ring(r1, z1)
            for i in range(seg):
                j = (i + 1) % seg
                self.face([a[i], a[j], b[j], b[i]], mat, tint, True)
        if cap and profile[-1][0] > 0.01:
            self.face(ring(profile[-1][0], profile[-1][1]), profile[-2][2], profile[-2][3])

    def ring(self, x, y, z, r0, r1, mat, tint, seg=32):
        for i in range(seg):
            a0, a1 = i / seg * math.tau, (i + 1) / seg * math.tau
            p = lambda r, a: (x + math.cos(a) * r, y + math.sin(a) * r, z)
            if r0 < 0.01:
                self.face([p(0, 0), p(r1, a0), p(r1, a1)], mat, tint)
            else:
                self.face([p(r0, a0), p(r1, a0), p(r1, a1), p(r0, a1)], mat, tint)

    def mark(self, x, y, z, R=7.0):
        """the landing mark: red, white, red"""
        self.ring(x, y, z, 0, R * 0.33, "paint", RED)
        self.ring(x, y, z, R * 0.33, R * 0.66, "paint", WHITE)
        self.ring(x, y, z, R * 0.66, R, "paint", RED)

    def house(self, x, y, z0, L, W, wall_h, roof_h, rot=0, wall=("plaster", WHITE), roof=("slate", SLATE), chimney=True, lit=0.6, door=TAR, rng=None, skirt=0.0):
        rng = rng or random
        self.push(x, y, z0, rot)
        hx, hy = L / 2, W / 2
        wm, wt = wall
        b = 0.0
        if skirt > 0:
            self.box(0, 0, -skirt, L + 0.3, W + 0.3, skirt + 0.25, "stone", STONE)
        self.face([(-hx, -hy, b), (hx, -hy, b), (hx, -hy, wall_h), (-hx, -hy, wall_h)], wm, wt)
        self.face([(hx, hy, b), (-hx, hy, b), (-hx, hy, wall_h), (hx, hy, wall_h)], wm, wt)
        self.face([(hx, -hy, b), (hx, hy, b), (hx, hy, wall_h), (hx, 0, wall_h + roof_h), (hx, -hy, wall_h)], wm, wt)
        self.face([(-hx, hy, b), (-hx, -hy, b), (-hx, -hy, wall_h), (-hx, 0, wall_h + roof_h), (-hx, hy, wall_h)], wm, wt)
        # roof slabs with an overhang, top and underside
        o = 0.45
        slope = roof_h / hy
        ex, ey, ez = hx + o, hy + o, wall_h - o * slope
        rz = wall_h + roof_h
        rm, rt = roof
        for sgn in (-1, 1):
            q = [(-ex, sgn * ey, ez), (ex, sgn * ey, ez), (ex, 0, rz), (-ex, 0, rz)]
            if sgn > 0:
                q = q[::-1]
            self.face(q, rm, rt)
            self.face([(p[0], p[1], p[2] - 0.12) for p in q[::-1]], "planks", DARKWOOD)
            # eave edge
            e = [(-ex, sgn * ey, ez - 0.12), (ex, sgn * ey, ez - 0.12), (ex, sgn * ey, ez), (-ex, sgn * ey, ez)]
            self.face(e if sgn < 0 else e[::-1], "planks", DARKWOOD)
        # door on the long -Y side, windows around
        self.box(-hx * 0.35, -hy - 0.04, 0, 1.0, 0.1, 2.0, "paint", door)
        def window(wx, wy, along_x, w=0.9, h=1.0, zc=None):
            zc = zc if zc is not None else min(1.15, wall_h - h - 0.25)
            glow = rng.random() < lit
            mat, tint = ("glass", WARM) if glow else ("paint", DARK)
            if along_x:
                self.box(wx, wy, zc, w, 0.1, h, mat, tint)
                self.box(wx, wy, zc - 0.08, w + 0.2, 0.18, 0.08, "paint", WHITE)
            else:
                self.box(wx, wy, zc, 0.1, w, h, mat, tint)
                self.box(wx, wy, zc - 0.08, 0.18, w + 0.2, 0.08, "paint", WHITE)
        n = max(1, int(L / 3.2))
        for i in range(n):
            wx = -hx + (i + 0.5) * L / n
            if abs(wx + hx * 0.35) > 1.2:
                window(wx, -hy - 0.03, True)
            window(wx, hy + 0.03, True)
        window(hx + 0.03, 0, False)
        window(-hx - 0.03, 0, False)
        if roof_h > 2.0:
            window(hx + 0.03, 0, False, 0.7, 0.8, wall_h + 0.3)
        if chimney:
            self.box(hx * 0.55, 0, wall_h + roof_h * 0.45, 0.7, 0.7, roof_h * 0.55 + 0.9, "stone", STONE)
        self.pop()

    def deck(self, x0, y0, x1, y1, z, piles=True, rail=None, tint=WOOD, step=4.5):
        """timber platform on piles; rail is a string of sides to fence, from 'nsew'"""
        cx, cy, sx, sy = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
        self.box(cx, cy, z - 0.28, sx, sy, 0.28, "planks", tint)
        self.box(cx, cy, z - 0.55, sx - 0.5, sy - 0.5, 0.27, "planks", DARKWOOD)
        if piles:
            nx, ny = max(1, round(sx / step)), max(1, round(sy / step))
            for i in range(nx + 1):
                for j in range(ny + 1):
                    if 0 < i < nx and 0 < j < ny and (i + j) % 2:
                        continue
                    px, py = x0 + 0.3 + (sx - 0.6) * i / nx, y0 + 0.3 + (sy - 0.6) * j / ny
                    edge = i in (0, nx) or j in (0, ny)
                    self.cyl(px, py, -3.5, z + (0.5 if edge and (i + j) % 3 == 0 else -0.3), 0.2, 0.17, "planks", DARKWOOD, 7)
        for side in (rail or ""):
            self.rail(*{"s": (x0, y0, x1, y0), "n": (x0, y1, x1, y1), "w": (x0, y0, x0, y1), "e": (x1, y0, x1, y1)}[side], z)

    def rail(self, ax, ay, bx, by, z, h=1.0):
        L = math.hypot(bx - ax, by - ay)
        n = max(1, round(L / 2.4))
        ang = math.atan2(by - ay, bx - ax)
        for i in range(n + 1):
            t = i / n
            self.box(ax + (bx - ax) * t, ay + (by - ay) * t, z, 0.11, 0.11, h, "planks", WOOD)
        for hz in (h - 0.08, h * 0.5):
            self.box((ax + bx) / 2, (ay + by) / 2, z + hz, L, 0.07, 0.07, "planks", WOOD, ang)

    def lamppost(self, x, y, z, h=3.6, name=None):
        self.cyl(x, y, z, z + h, 0.07, 0.05, "paint", DARK, 6)
        self.box(x, y, z + h, 0.34, 0.34, 0.06, "paint", DARK)
        self.box(x, y, z + h - 0.36, 0.24, 0.24, 0.36, "lamp", LAMP)
        self.empty("Lamp_" + (name or str(len(self.empties))), x, y, z + h - 0.2)

    def crates(self, x, y, z, n=3, rng=None):
        rng = rng or random
        for i in range(n):
            s = 0.8 + rng.random() * 0.6
            self.box(x + rng.uniform(-1.2, 1.2), y + rng.uniform(-1.2, 1.2), z, s, s, s * rng.uniform(0.7, 1.0), "planks", rng.choice([WOOD, DARKWOOD, CREAM]), rng.random() * 1.5)
        self.cyl(x + 1.6, y - 0.4, z, z + 0.95, 0.32, 0.32, "paint", rng.choice([RED, BLUE, OXIDE]), 9)

    def hull(self, L, beam, keel, deck_z, sheer, top, bottom, nst=14, stripe=None, deck=("planks", WOOD), bulwark=0.6):
        """a boat hull along +X, bow at +L/2"""
        def station(i):
            s = i / (nst - 1)
            x = (s - 0.5) * L
            b = beam / 2 * min(1.0, 0.7 + 1.5 * s)
            if s > 0.5:
                b *= max(0.0, 1 - ((s - 0.5) / 0.5) ** 2.3)
            b = max(b, 0.02)
            g = deck_z + bulwark + sheer * max(0.0, s - 0.35) ** 2 * 2.4
            rise = keel * (1 - 0.75 * max(0.0, s - 0.7) / 0.3)
            x += max(0.0, s - 0.8) * (g - 0.2) * 0.5  # raked stem
            return x, [(0.0, rise), (b * 0.7, rise * 0.55), (b * 0.96, 0.25), (b, g)], g
        st = [station(i) for i in range(nst)]
        for i in range(nst - 1):
            (xa, A, ga), (xb, Bq, gb) = st[i], st[i + 1]
            for k in range(3):
                tint = bottom if k < 2 else top
                for sg in (1, -1):
                    q = [(xa, sg * A[k][0], A[k][1]), (xb, sg * Bq[k][0], Bq[k][1]), (xb, sg * Bq[k + 1][0], Bq[k + 1][1]), (xa, sg * A[k + 1][0], A[k + 1][1])]
                    self.face(q if sg < 0 else q[::-1], "paint", tint, True)
            for sg in (1, -1):
                # inside of the bulwark, the cap rail and the deck
                ba, bb = A[3][0], Bq[3][0]
                q = [(xa, sg * (ba - 0.12), deck_z), (xb, sg * (bb - 0.12), deck_z), (xb, sg * (bb - 0.12), gb), (xa, sg * (ba - 0.12), ga)]
                self.face(q if sg > 0 else q[::-1], "paint", stripe or top)
                c = [(xa, sg * (ba - 0.14), ga), (xb, sg * (bb - 0.14), gb), (xb, sg * (bb + 0.03), gb + 0.02), (xa, sg * (ba + 0.03), ga + 0.02)]
                self.face(c if sg < 0 else c[::-1], "paint", stripe or WHITE)
            d = [(xa, -(A[3][0] - 0.12), deck_z), (xb, -(Bq[3][0] - 0.12), deck_z), (xb, Bq[3][0] - 0.12, deck_z), (xa, A[3][0] - 0.12, deck_z)]
            self.face(d, deck[0], deck[1])
        x0, A, g0 = st[0]
        self.face([(x0, -A[k][0], A[k][1]) for k in (3, 2, 1)] + [(x0, 0, A[0][1])] + [(x0, A[k][0], A[k][1]) for k in (1, 2, 3)], "paint", top)

    def dinghy(self, x, y, rot, tint):
        self.push(x, y, 0, rot)
        self.hull(4.6, 1.8, -0.35, 0.15, 0.25, tint, OXIDE, nst=8, bulwark=0.4)
        self.box(-0.6, 0, 0.3, 0.3, 1.5, 0.06, "planks", WOOD)
        self.box(0.9, 0, 0.3, 0.3, 1.3, 0.06, "planks", WOOD)
        self.pop()

    def finish(self):
        bm = self.bm
        bm.normal_update()
        # ambient occlusion into the corner colours
        tree = BVHTree.FromBMesh(bm)
        rnd = random.Random(5)
        dirs = []
        while len(dirs) < 20:
            d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
            if 0.05 < d.length < 1:
                dirs.append(d.normalized())
        for f in bm.faces:
            if MATS[f.material_index] in ("glass", "lamp"):
                continue
            n = f.normal
            c = f.calc_center_median()
            for lp in f.loops:
                o = lp.vert.co * 0.7 + c * 0.3 + n * 0.05
                hit = 0.0
                tot = 0.0
                for d in dirs:
                    w = d.dot(n)
                    if w <= 0.05:
                        d = -d
                        w = -w
                    if w <= 0.05:
                        continue
                    tot += w
                    h = tree.ray_cast(o, d, 5.0)
                    if h[0] is not None:
                        hit += w * (1 - h[3] / 5.0) ** 0.5
                ao = 1 - 0.55 * hit / max(tot, 1e-6)
                # things near the waterline are wet and dark
                wet = min(1.0, max(0.0, (lp.vert.co.z + 0.2) / 1.2)) * 0.3 + 0.7 if self.name != "Station" else 1.0
                k = ao * wet
                cc = lp[self.col]
                lp[self.col] = (cc[0] * k, cc[1] * k, cc[2] * k, 1.0)
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        for m in MATS:
            me.materials.append(bpy.data.materials[m])
        ca = me.color_attributes
        ca.active_color = ca["Col"]
        ca.render_color_index = list(ca.keys()).index("Col")
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(ob)
        for name, p in self.empties:
            e = bpy.data.objects.new(f"{self.name}_{name}", None)
            e.empty_display_size = 0.4
            e.location = p
            e.parent = ob
            bpy.context.collection.objects.link(e)
        return ob


# ---------------------------------------------------------------- scene and materials
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for blk in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
    for d in list(blk):
        if d.users == 0:
            blk.remove(d)

os.makedirs(os.path.join(REPO, "public", "tex"), exist_ok=True)
for m in MATS:
    mat = bpy.data.materials.get(m) or bpy.data.materials.new(m)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    for n in [n for n in nt.nodes if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL")]:
        nt.nodes.remove(n)
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    if m in TEX:
        src = os.path.join(REPO, ".cache", "tex", "props", TEX[m] + ".jpg")
        img = bpy.data.images.load(src, check_existing=True)
        # a smaller copy for the game
        out = os.path.join(REPO, "public", "tex", f"prop_{m}.jpg")
        cp = img.copy()
        cp.scale(1024, 1024)
        cp.filepath_raw = out
        cp.file_format = "JPEG"
        bpy.context.scene.render.image_settings.quality = 82
        cp.save_render(out)
        bpy.data.images.remove(cp)
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1.0
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        nt.links.new(attr.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
        if m in ("glass", "lamp"):
            nt.links.new(attr.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 3.0 if m == "glass" else 12.0
    bsdf.inputs["Roughness"].default_value = 0.55 if m == "paint" else 0.9

rng = random.Random(11)

# ---------------------------------------------------------------- Kettle Buoy: the mail raft
b = Builder("Raft")
b.box(0, 0, 0.3, 15, 15, 0.3, "planks", WOOD)
for y in (-6.2, -2.1, 2.1, 6.2):
    b.box(0, y, -0.55, 15.4, 1.5, 0.85, "iron", BLUE if abs(y) > 3 else RUST)
b.mark(0, 0, 0.615)
for sx in (-1, 1):
    for sy in (-1, 1):
        b.cyl(sx * 7.1, sy * 7.1, 0.6, 1.7, 0.14, 0.12, "planks", DARKWOOD, 7)
b.lamppost(7.1, 7.1, 1.7, 1.6, "a")
b.lamppost(-7.1, -7.1, 1.7, 1.6, "b")
# flag mast and bell frame
b.cyl(-7.0, 7.0, 0.6, 8.2, 0.11, 0.07, "paint", WHITE, 7)
b.face([(-7.0, 7.0, 8.0), (-7.0, 7.0, 6.8), (-4.9, 7.0, 7.1), (-4.9, 7.0, 7.9)], "paint", RED)
b.face([(-4.9, 7.0, 7.9), (-4.9, 7.0, 7.1), (-7.0, 7.0, 6.8), (-7.0, 7.0, 8.0)], "paint", RED)
for sx in (-1, 1):
    b.box(7.0 + 0.0, -7.0 + sx * 0.9, 0.6, 0.14, 0.14, 2.6, "planks", DARKWOOD)
b.box(7.0, -7.0, 3.2, 0.16, 2.2, 0.16, "planks", DARKWOOD)
b.lathe(7.0, -7.0, [(0.42, 2.25, "paint", OCHRE), (0.36, 2.5, "paint", OCHRE), (0.2, 2.95, "paint", OCHRE), (0.05, 3.2, "paint", OCHRE)], 10)
b.crates(-5.6, -5.8, 0.6, 3, rng)
raft = b.finish()

# ---------------------------------------------------------------- jetty head shared by village and cove
def jetty_head(b, length):
    b.deck(-7.6, -7.6, 7.6, 7.6, 1.5)
    b.mark(0, 0, 1.515)
    b.deck(-1.9, 7.6, 1.9, length, 1.5, rail="we", step=5)
    for sx, sy in ((-1, -1), (1, -1)):
        b.lamppost(sx * 7.3, sy * 7.3, 1.5, 3.2)
    b.lamppost(-1.7, length * 0.55, 1.5, 3.4)
    b.dinghy(9.6, 3.0, math.pi / 2 + 0.1, rng.choice([BLUE, GREEN, RED]))


# ---------------------------------------------------------------- Needle's Eye: the cove jetty and a hermit's hut
b = Builder("Cove")
jetty_head(b, 46)
b.deck(-10, 46, 10, 66, 1.5, rail="nw")
b.house(-2.5, 57.5, 1.5, 8, 5.4, 2.5, 2.1, 0.0, ("planks", TAR), ("iron", RUST), True, 1.0, RED, rng)
b.crates(6.5, 51, 1.5, 4, rng)
b.lamppost(9.4, 47, 1.5, 3.4)
# drying rack
for x in (4.5, 8.5):
    b.box(x, 62, 1.5, 0.1, 0.1, 2.2, "planks", DARKWOOD)
b.box(6.5, 62, 3.6, 4.2, 0.08, 0.08, "planks", DARKWOOD)
for i in range(5):
    b.box(4.9 + i * 0.8, 62, 2.9, 0.5, 0.03, 0.7, "paint", rng.choice([CREAM, BLUE, RED]))
b.dinghy(-11.6, 50, math.pi / 2, OCHRE)
cove = b.finish()

# ---------------------------------------------------------------- Gannet's Rest: the stilt village
b = Builder("Village")
jetty_head(b, 50)
PLATS = [(-24, 50, 24, 82), (-58, 70, -30, 100), (30, 74, 62, 104), (-16, 90, 18, 124), (-50, 108, -22, 132), (24, 112, 50, 134)]
for (x0, y0, x1, y1) in PLATS:
    b.deck(x0, y0, x1, y1, 1.5)
for (x0, y0, x1, y1) in ((-30, 78, -24, 81), (24, 77, 30, 80), (-22, 110, -16, 113), (18, 114, 24, 117), (-2, 82, 2, 90)):
    b.deck(x0, y0, x1, y1, 1.5, piles=False)
b.rail(-24, 50, -1.9, 50, 1.5); b.rail(1.9, 50, 24, 50, 1.5)
b.rail(-58, 70, -30, 70, 1.5); b.rail(30, 74, 62, 74, 1.5); b.rail(62, 74, 62, 104, 1.5); b.rail(-58, 70, -58, 100, 1.5)
HOUSES = [
    # x, y, L, W, wall_h, roof_h, rot, wall, roof
    (-13, 70, 10, 6.5, 2.8, 2.6, 0.0, ("plaster", WHITE), ("slate", SLATE)),
    (13, 68, 8, 6, 2.6, 2.4, 0.05, ("plaster", OCHRE), ("slate", SLATE)),
    (-44, 86, 9, 6.5, 2.7, 2.5, math.pi / 2, ("plaster", BLUE), ("slate", SLATE)),
    (46, 90, 11, 7, 3.0, 2.8, math.pi / 2, ("plaster", WHITE), ("slate", col("7d6a5c"))),
    (0, 108, 12, 7.5, 3.4, 3.4, 0.0, ("plaster", CREAM), ("slate", SLATE)),
    (-37, 121, 8, 6, 2.6, 2.3, 0.0, ("planks", TAR), ("iron", RUST)),
    (37, 124, 9, 6, 2.6, 2.4, -0.04, ("plaster", GREEN), ("slate", SLATE)),
    (48, 80, 6, 4.5, 2.3, 1.6, 0.0, ("planks", TAR), ("iron", SLATE)),
    (-44, 74.5, 5, 4, 2.2, 1.5, 0.0, ("planks", DARKWOOD), ("iron", RUST)),
]
for (x, y, L, W, wh, rh, rot, wall, roof) in HOUSES:
    b.house(x, y, 1.5, L * 1.25, W * 1.25, wh * 1.15, rh * 1.25, rot, wall, roof, True, 0.7, rng.choice([TAR, RED, BLUE, GREEN]), rng)
# the hall has a bell turret
b.box(-3.6, 108, 1.5 + 3.4 + 2.8, 1.5, 1.5, 3.6, "plaster", CREAM)
b.lathe(-3.6, 108, [(1.25, 11.3, "slate", SLATE), (0.5, 12.6, "slate", SLATE), (0.05, 14.0, "slate", SLATE)], 4)
for (x, y) in ((-20, 53), (20, 53), (-33, 73), (33, 77), (-12, 93), (14, 121), (-47, 111), (27, 115), (59, 101), (-55, 97)):
    b.lamppost(x, y, 1.5, 3.4)
for (x, y) in ((20, 60), (-20, 78), (56, 98), (-26, 128), (8, 96), (-52, 92)):
    b.crates(x, y, 1.5, 3, rng)
for (x, y, r) in ((-26.5, 60, math.pi / 2), (27, 66, math.pi / 2 + 0.15), (64.6, 84, math.pi / 2), (-60.6, 80, math.pi / 2 - 0.1), (-8, 48, 0.1)):
    b.dinghy(x, y, r, rng.choice([BLUE, GREEN, RED, OCHRE, WHITE]))
village = b.finish()

# ---------------------------------------------------------------- the Marigold
b = Builder("Trawler")
b.hull(24, 6.6, -1.3, 2.3, 1.1, MARI, OXIDE, nst=16, stripe=WHITE, bulwark=0.75)
# hatch with the landing mark on it, forward
b.box(3.2, 0, 2.3, 6.2, 4.4, 0.7, "planks", CREAM)
b.mark(3.2, 0, 3.015, 2.1)
# wheelhouse aft
b.box(-6.2, 0, 2.3, 5.0, 3.6, 2.5, "plaster", WHITE)
b.box(-6.2, 0, 4.8, 5.8, 4.2, 0.16, "paint", OXIDE)
for y in (-1.83, 1.83):
    for x in (-7.6, -6.2, -4.8):
        b.box(x, y, 3.5, 0.9, 0.08, 0.8, "glass", WARM)
for y in (-1.0, 0.0, 1.0):
    b.box(-3.68, y, 3.5, 0.08, 0.8, 0.8, "glass", WARM)
b.cyl(-7.4, 0.8, 4.9, 6.6, 0.32, 0.28, "paint", DARK, 9)
b.cyl(-7.4, 0.8, 6.2, 6.45, 0.33, 0.33, "paint", MARI, 9)
# mast, boom and lights
b.cyl(-3.4, 0, 2.3, 11.5, 0.16, 0.09, "paint", CREAM, 8)
b.push(m=Matrix.Translation((-3.4, 0, 5.2)) @ Matrix.Rotation(math.radians(-62), 4, "Y"))
b.cyl(0, 0, 0, 9.0, 0.1, 0.07, "paint", CREAM, 7)
b.pop()
b.box(-3.4, 0, 11.5, 0.22, 0.22, 0.26, "lamp", LAMP)
b.empty("Lamp_mast", -3.4, 0, 11.6)
b.box(-6.2, 1.95, 5.0, 0.2, 0.2, 0.2, "lamp", (0.2, 1.0, 0.3))
b.box(-6.2, -1.95, 5.0, 0.2, 0.2, 0.2, "lamp", (1.0, 0.15, 0.1))
# gallows and net drum at the stern
for y in (-2.2, 2.2):
    b.box(-10.6, y, 2.3, 0.2, 0.2, 3.4, "paint", DARK)
b.box(-10.6, 0, 5.6, 0.2, 4.6, 0.2, "paint", DARK)
b.push(m=Matrix.Translation((-9.4, 0, 3.2)) @ Matrix.Rotation(math.radians(90), 4, "X"))
b.cyl(0, 0, -1.5, 1.5, 0.7, 0.7, "paint", GREEN, 10)
b.pop()
b.crates(8.2, 0, 2.3, 2, rng)
for y in (-2.6, 2.6):
    b.cyl(-1.0, y * 0.98, 2.2, 3.4, 0.25, 0.25, "paint", col("d94f1e"), 8)  # fenders/floats on the rail
trawler = b.finish()

# ---------------------------------------------------------------- Old Tom: the weather station (origin = top of the pad)
b = Builder("Station")
b.cyl(0, 0, -4.0, 0.0, 9.6, 9.0, "stone", STONE, 24)
b.mark(0, 0, 0.02)
# hut
b.box(17, 6, -4.0, 10.6, 7.6, 4.0, "stone", STONE)
b.house(17, 6, 0.0, 9, 6, 2.6, 1.6, 0.0, ("iron", col("9fb5a8")), ("iron", RUST), False, 1.0, RED, rng)
# radome
b.cyl(15, -9, -4.0, 2.4, 2.4, 2.3, "plaster", WHITE, 14)
prof = [(2.3, 2.4, "paint", WHITE)]
for i in range(1, 9):
    a = -0.5 + i / 8 * (math.pi / 2 + 0.5)
    prof.append((3.3 * math.cos(a), 4.2 + 3.3 * math.sin(a), "paint", WHITE))
b.lathe(15, -9, prof, 18, cap=False)
# lattice mast with a lamp
mx, my, mh = -15.0, -6.0, 16.0
b.box(mx, my, -4.0, 3.2, 3.2, 4.0, "stone", STONE)
for sx in (-1, 1):
    for sy in (-1, 1):
        for k in range(8):
            z0, z1 = mh * k / 8, mh * (k + 1) / 8
            w0, w1 = 1.2 * (1 - 0.8 * k / 8), 1.2 * (1 - 0.8 * (k + 1) / 8)
            b.push(m=Matrix.Translation((mx + sx * w0, my + sy * w0, z0)) @ Vector((0, 0, 1)).rotation_difference(Vector((sx * (w1 - w0), sy * (w1 - w0), z1 - z0)).normalized()).to_matrix().to_4x4())
            b.cyl(0, 0, 0, math.hypot(z1 - z0, (w1 - w0) * 1.414), 0.06, 0.06, "paint", RED if k % 2 == 0 else WHITE, 5, caps=False)
            b.pop()
for k in range(1, 8):
    w = 1.2 * (1 - 0.8 * k / 8)
    z = mh * k / 8
    for (ax, ay, bx, by) in ((-w, -w, w, -w), (w, -w, w, w), (w, w, -w, w), (-w, w, -w, -w)):
        b.box(mx + (ax + bx) / 2, my + (ay + by) / 2, z, math.hypot(bx - ax, by - ay), 0.06, 0.06, "paint", WHITE, math.atan2(by - ay, bx - ax))
b.box(mx, my, mh, 0.4, 0.4, 0.5, "lamp", (1.0, 0.2, 0.12))
b.empty("Lamp_mast", mx, my, mh + 0.3)
b.cyl(mx, my, mh + 0.5, mh + 2.4, 0.04, 0.03, "paint", DARK, 5)
for a in range(3):
    ang = a * math.tau / 3
    b.box(mx + math.cos(ang) * 0.5, my + math.sin(ang) * 0.5, mh + 2.3, 1.0, 0.04, 0.04, "paint", DARK, ang)
    b.lathe(mx + math.cos(ang) * 1.0, my + math.sin(ang) * 1.0, [(0.02, mh + 2.15, "paint", DARK), (0.16, mh + 2.3, "paint", DARK), (0.02, mh + 2.45, "paint", DARK)], 6, cap=False)
# instrument screen and fuel drums
for sx in (-1, 1):
    for sy in (-1, 1):
        b.box(-4 + sx * 0.5, 15 + sy * 0.5, -3.0, 0.08, 0.08, 4.3, "paint", WHITE)
b.box(-4, 15, 1.3, 1.3, 1.3, 1.1, "paint", WHITE)
b.box(-4, 15, 2.4, 1.6, 1.6, 0.1, "paint", WHITE)
for i in range(4):
    b.cyl(24.2, 1.5 + i * 0.75, -3.0, 0.95, 0.33, 0.33, "paint", rng.choice([RED, BLUE, OXIDE]), 9)
b.lamppost(10.5, 1.5, -1.0, 4.2)
station = b.finish()

# ---------------------------------------------------------------- Harrow harbour (origin = HOME; +X east, -Y is south, towards the quay)
b = Builder("Harbour")
QY = -92.0  # quay centre line
# the breakwater from the lighthouse to the island, with a wider wharf in the middle
b.box(140, QY, -6.0, 372, 13, 8.6, "stone", STONE)
b.box(205, QY - 16, -6.0, 190, 34, 8.6, "stone", STONE)
b.box(140, QY + 6.0, 2.6, 372, 1.0, 0.9, "stone", STONE)  # sea wall along the outer... inner edge kept low
TOP = 2.6
# lighthouse on a round bastion at the west end
LX, LY = -52.0, QY
b.cyl(LX, LY, -6.0, 3.4, 11.5, 10.2, "stone", STONE, 20)
b.lathe(LX, LY, [
    (4.5, 3.4, "plaster", WHITE), (4.1, 9.0, "plaster", RED), (3.75, 14.0, "plaster", WHITE), (3.2, 22.0, "plaster", WHITE),
    (4.3, 22.5, "paint", DARK), (4.3, 22.8, "paint", DARK), (2.5, 22.8, "glass", LAMP), (2.5, 25.6, "paint", DARK),
    (2.9, 25.8, "paint", OXIDE), (1.6, 27.3, "paint", OXIDE), (0.25, 28.0, "paint", OXIDE), (0.12, 29.4, "paint", DARK), (0.0, 29.5, "paint", DARK)], 20, cap=False)
for i in range(14):
    a = i / 14 * math.tau
    b.box(LX + math.cos(a) * 4.15, LY + math.sin(a) * 4.15, 22.8, 0.06, 0.06, 1.1, "paint", DARK)
b.lathe(LX, LY, [(4.18, 23.85, "paint", DARK), (4.18, 23.95, "paint", DARK)], 20, cap=False)
b.box(LX + 4.4, LY, 3.4, 0.3, 1.2, 2.1, "paint", TAR)
for (z, a) in ((7.0, 0.3), (12.0, 2.4), (17.0, 4.2)):
    b.box(LX + math.cos(a) * (4.25 - (z - 3.4) * 0.07), LY + math.sin(a) * (4.25 - (z - 3.4) * 0.07), z, 0.5, 0.5, 0.9, "paint", DARK, a)
b.empty("Lamp_lighthouse", LX, LY, 24.2)
# keeper's house by the tower
b.house(LX + 17, QY - 0.5, TOP, 8, 5.6, 2.6, 2.3, 0.0, ("plaster", WHITE), ("slate", SLATE), True, 0.8, RED, rng, skirt=0.3)
# the wharf: boathouse with a slip, the post office, cottages, stores
b.house(250, QY - 21, TOP, 24, 15, 5.2, 4.2, 0.0, ("planks", TAR), ("iron", RUST), False, 0.3, RED, rng, skirt=0.3)
b.box(250, QY - 13.3, TOP, 13, 0.25, 4.4, "paint", DARK)  # the open door
ramp = [(242, QY + 6.5, TOP + 0.05), (258, QY + 6.5, TOP + 0.05), (258, QY + 26, -1.4), (242, QY + 26, -1.4)]
b.face(ramp, "planks", WOOD)
b.face([(242, QY + 26, -4), (258, QY + 26, -4), (258, QY + 26, -1.4), (242, QY + 26, -1.4)][::-1], "stone", STONE)
b.face([(242, QY + 6.5, -4), (242, QY + 26, -4), (242, QY + 26, -1.4), (242, QY + 6.5, TOP)][::-1], "stone", STONE)
b.face([(258, QY + 6.5, -4), (258, QY + 26, -4), (258, QY + 26, -1.4), (258, QY + 6.5, TOP)], "stone", STONE)
b.house(205, QY - 20, TOP, 13, 8, 3.4, 3.2, 0.0, ("plaster", WHITE), ("slate", SLATE), True, 1.0, RED, rng, skirt=0.3)  # post office
b.box(205, QY - 15.9, TOP + 2.75, 4.2, 0.12, 0.7, "paint", RED)
b.cyl(196.5, QY - 14.6, TOP, TOP + 1.3, 0.3, 0.3, "paint", RED, 9)  # pillar box
b.house(172, QY - 24, TOP, 9, 6.5, 2.8, 2.6, 0.06, ("plaster", OCHRE), ("slate", SLATE), True, 0.8, TAR, rng, skirt=0.3)
b.house(150, QY - 22, TOP, 9.5, 6.5, 2.7, 2.5, -0.05, ("plaster", BLUE), ("slate", SLATE), True, 0.8, TAR, rng, skirt=0.3)
b.house(128, QY - 23, TOP, 8, 6, 2.6, 2.4, 0.0, ("plaster", CREAM), ("slate", col("7d6a5c")), True, 0.8, GREEN, rng, skirt=0.3)
b.house(282, QY - 24, TOP, 10, 7, 2.6, 2.0, math.pi / 2, ("planks", DARKWOOD), ("iron", SLATE), False, 0.4, TAR, rng, skirt=0.3)
for x in range(-30, 330, 36):
    b.lamppost(x, QY + 4.6, TOP + 0.9, 3.4)
for x in range(-20, 330, 24):
    b.cyl(x, QY + 6.0, TOP + 0.9, TOP + 1.35, 0.22, 0.26, "paint", DARK, 8)  # bollards
for (x, y) in ((224, QY - 6), (160, QY - 8), (300, QY - 10), (110, QY - 2), (232, QY - 30)):
    b.crates(x, y, TOP, 4, rng)
# a floating pontoon where the mail plane ties up, and boats along the wall
b.deck(40, QY + 7, 44, QY + 40, 0.75, piles=False)
b.deck(30, QY + 40, 54, QY + 46, 0.75, piles=False)
for (x, y) in ((30.5, QY + 40.5), (53.5, QY + 40.5), (30.5, QY + 45.5), (53.5, QY + 45.5)):
    b.cyl(x, y, -3.5, 2.2, 0.22, 0.2, "planks", DARKWOOD, 7)
b.lamppost(53.4, QY + 43, 0.75, 3.0)
for (x, y, r) in ((80, QY + 8.2, 0.0), (96, QY + 8.2, 0.05), (130, QY + 8.3, math.pi), (176, QY + 8.2, 0.0), (190, QY + 8.2, math.pi), (36, QY + 30, math.pi / 2)):
    b.dinghy(x, y, r, rng.choice([BLUE, GREEN, RED, OCHRE, WHITE]))
harbour = b.finish()

# ---------------------------------------------------------------- lay out to look at, save, export
objs = [raft, cove, village, trawler, station, harbour]
view = {"Raft": (0, 60), "Cove": (60, 60), "Village": (-140, 40), "Trawler": (30, 100), "Station": (90, 110), "Harbour": (0, -60)}
for o in objs:
    o.location = (view[o.name][0], view[o.name][1], 0)
os.makedirs(os.path.join(REPO, ".cache", "blend"), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, ".cache", "blend", "props.blend"))
saved = [o.location.copy() for o in objs]
for o in objs:
    o.location = (0, 0, 0)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True, export_materials="EXPORT", export_extras=True)
if "export_image_format" in props:
    kw["export_image_format"] = "NONE"
if "export_vertex_color" in props:
    kw["export_vertex_color"] = "ACTIVE"
if "export_all_vertex_colors" in props:
    kw["export_all_vertex_colors"] = False
bpy.ops.export_scene.gltf(**kw)
for o, loc in zip(objs, saved):
    o.location = loc
print("exported", os.path.getsize(OUT) // 1024, "kB", {o.name: len(o.data.polygons) for o in objs})
