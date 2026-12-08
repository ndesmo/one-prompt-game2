# Builds the sea-stack rock variants as unit-sized meshes with baked occlusion in vertex colours.
# Run inside Blender with REPO set to the repository folder:
#   exec(open(REPO + "/tools/blender/build_rocks.py").read(), {"REPO": REPO})
# Each variant has its widest waterline radius near 1 and its top at z = 1; the game scales
# them to the radius and height it wants. Output: public/models/rocks.glb
import bpy, bmesh, math, os
import numpy as np

OUT = os.path.join(REPO, "public", "models", "rocks.glb")
os.makedirs(os.path.dirname(OUT), exist_ok=True)
NTH, NZ = 128, 150          # build resolution, before decimation
ZMIN = -0.12                # how far below the waterline the mesh goes (in heights)
TARGET_TRIS = 4200


def hash3(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF) / float(0x1000000)


def vnoise(p, seed):
    """Value noise on an (N,3) array, 0..1."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    u = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (u[:, 0] if dx else 1 - u[:, 0]) * (u[:, 1] if dy else 1 - u[:, 1]) * (u[:, 2] if dz else 1 - u[:, 2])
                out = out + w * hash3(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def fbm(p, seed, octaves=4):
    s, a, n = 0, 0.5, 0
    for o in range(octaves):
        s = s + a * vnoise(p * (2.03 ** o), seed + o * 31)
        n += a
        a *= 0.5
    return s / n


def worley(p, seed):
    """F1 and F2 distances to scattered points, on an (N,3) array."""
    i = np.floor(p).astype(np.int64)
    f1 = np.full(len(p), 9.0)
    f2 = np.full(len(p), 9.0)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                cx, cy, cz = i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz
                px = cx + hash3(cx, cy, cz, seed)
                py = cy + hash3(cx, cy, cz, seed + 1)
                pz = cz + hash3(cx, cy, cz, seed + 2)
                d = np.sqrt((p[:, 0] - px) ** 2 + (p[:, 1] - py) ** 2 + (p[:, 2] - pz) ** 2)
                closer = d < f1
                f2 = np.where(closer, f1, np.minimum(f2, d))
                f1 = np.where(closer, d, f1)
    return f1, f2


def build_stack(name, seed, profile, aspect, lean=0.0, tilt=0.0, lobe=0.19, strata_amp=0.075, joints=6, facet=0.07, boulders=4):
    """profile: list of (t, radius) from waterline (t=0) to top (t=1). aspect: typical height / radius,
    used so the noise is not stretched when the game scales the mesh."""
    rs = np.random.RandomState(seed)
    th = np.linspace(0, 2 * np.pi, NTH, endpoint=False)
    z = np.linspace(ZMIN, 1.0, NZ)
    TH, Z = np.meshgrid(th, z)              # (NZ, NTH)
    T = np.clip(Z, 0, 1)
    pt, pr = zip(*profile)
    P = np.interp(T, pt, pr)
    # widen below the waterline so the base looks planted
    P = P * (1 + np.clip(-Z, 0, 1) * 1.2)

    # slow lobes round the plan, twisting a little with height
    L = np.ones_like(TH)
    for k in range(1, 6):
        L += (lobe / k ** 0.8) * rs.uniform(0.5, 1.0) * np.cos(k * TH + rs.uniform(0, 6.28) + Z * rs.uniform(-1.8, 1.8))

    # strata: bands of harder and softer rock make ledges and undercuts
    nb = rs.randint(9, 16)
    edges = np.sort(rs.uniform(0, 1, nb))
    vals = rs.uniform(-1, 1, nb + 1)
    ring_pts = np.stack([np.cos(TH).ravel() * 2.2, np.sin(TH).ravel() * 2.2, Z.ravel() * 1.5 + seed], 1)
    wob = (fbm(ring_pts, seed + 3, 3).reshape(TH.shape) - 0.5) * 0.16
    zz = T + wob
    S = np.zeros_like(TH)
    for b in range(nb + 1):
        lo = edges[b - 1] if b > 0 else -1
        hi = edges[b] if b < nb else 2
        w = 0.004
        m = 1 / (1 + np.exp(-(zz - lo) / w)) * (1 - 1 / (1 + np.exp(-(zz - hi) / w)))
        S += m * vals[b]
    # ledges are not complete rings: their strength comes and goes round the rock
    S *= strata_amp * (0.25 + 1.5 * fbm(ring_pts * 1.7 + 40, seed + 5, 3).reshape(TH.shape))

    # vertical joints: narrow cracks running up the face
    J = np.zeros_like(TH)
    for j in range(joints):
        t0 = rs.uniform(0, 6.28)
        slant = rs.uniform(-0.3, 0.3)
        w = rs.uniform(0.025, 0.07)
        depth = rs.uniform(0.05, 0.16)
        z0, z1 = sorted(rs.uniform(-0.2, 1.2, 2))
        zcol = np.stack([Z.ravel() * 5, Z.ravel() * 0 + j * 7.1, Z.ravel() * 0 + seed], 1)
        wander = (fbm(zcol, seed + 60 + j, 3).reshape(TH.shape) - 0.5) * 0.5
        strength = np.clip(fbm(zcol * 0.7 + 9, seed + 80 + j, 2).reshape(TH.shape) * 2.2 - 0.6, 0, 1)
        d = np.angle(np.exp(1j * (TH - t0 - slant * Z - wander)))
        J -= depth * strength * np.exp(-(d / w) ** 2) * (Z > z0) * (Z < z1 + 0.2)

    # blocky facets and fine roughness, sampled in roughly isotropic space
    X0, Y0 = np.cos(TH) * P, np.sin(TH) * P
    pts = np.stack([X0.ravel(), Y0.ravel(), Z.ravel() * aspect], 1)
    f1, f2 = worley(pts * 2.6, seed + 11)
    F = ((f2 - f1) * 0.9 - 0.25).reshape(TH.shape) * facet
    f1b, f2b = worley(pts * 6.5, seed + 17)
    F += ((f2b - f1b) - 0.3).reshape(TH.shape) * facet * 0.4
    N = (fbm(pts * 3.0, seed + 23, 4).reshape(TH.shape) - 0.5) * 0.14 + (fbm(pts * 0.9, seed + 27, 2).reshape(TH.shape) - 0.5) * 0.25

    disp = S + J + F + N
    R = P * L * (1 + disp)
    R_smooth = P * L

    # lean and a slanted top
    lean_dir = rs.uniform(0, 6.28)
    CX = math.cos(lean_dir) * lean * T * T
    CY = math.sin(lean_dir) * lean * T * T
    tilt_dir = rs.uniform(0, 6.28)
    ZZ = Z * (1 - tilt * 0.5 * (1 + np.cos(TH - tilt_dir)) * T)
    X = CX + np.cos(TH) * R
    Y = CY + np.sin(TH) * R

    # occlusion: cracks and the undersides of ledges are darker
    cavity = R / R_smooth - 1
    dRdz = np.gradient(R, axis=0) / np.gradient(Z, axis=0) / aspect
    ao = np.clip(1 + cavity * 3.2, 0.3, 1) * (1 - np.clip(dRdz * 1.3, 0, 0.45))
    ao = np.clip(ao, 0.25, 1)

    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Color")
    rows = []
    for i in range(NZ):
        rows.append([bm.verts.new((X[i, j], Y[i, j], ZZ[i, j])) for j in range(NTH)])
    vert_ao = {}
    for i in range(NZ):
        for j in range(NTH):
            vert_ao[rows[i][j]] = ao[i, j]
    # cap: rings shrinking to a point, a low dome with its own lumps
    top_r, top_x, top_y, top_z = R[-1], X[-1], Y[-1], ZZ[-1]
    cx, cy = top_x.mean(), top_y.mean()
    for c in (0.94, 0.82, 0.62, 0.38, 0.16):
        ring = []
        for j in range(NTH):
            px, py = cx + (top_x[j] - cx) * c, cy + (top_y[j] - cy) * c
            bump = (hash3(int(px * 9), int(py * 9), 0, seed) - 0.5) * 0.012
            v = bm.verts.new((px, py, top_z[j] + (1 - c * c) * 0.02 / max(aspect / 3, 0.5) + bump))
            vert_ao[v] = 1.0
            ring.append(v)
        rows.append(ring)
    centre = bm.verts.new((cx, cy, float(top_z.mean()) + 0.024 / max(aspect / 3, 0.5)))
    vert_ao[centre] = 1.0
    for i in range(len(rows) - 1):
        for j in range(NTH):
            j2 = (j + 1) % NTH
            bm.faces.new((rows[i][j], rows[i][j2], rows[i + 1][j2], rows[i + 1][j]))
    for j in range(NTH):
        bm.faces.new((rows[-1][j], rows[-1][(j + 1) % NTH], centre))

    # boulders fallen at the foot
    for b in range(boulders):
        a = rs.uniform(0, 6.28)
        dist = float(np.interp(0, pt, pr)) * rs.uniform(1.05, 1.5)
        size = rs.uniform(0.1, 0.24)
        geom = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=size)
        sq = rs.uniform(0.5, 0.9)
        for v in geom["verts"]:
            n = 0.75 + 0.5 * hash3(int(v.co.x * 40 + 99), int(v.co.y * 40 + 99), int(v.co.z * 40 + 99), seed + b)
            v.co.x = v.co.x * n + math.cos(a) * dist
            v.co.y = v.co.y * n * rs.uniform(0.9, 1.1) + math.sin(a) * dist
            v.co.z = (v.co.z * n * sq + size * 0.25) / aspect * 1.5
            vert_ao[v] = 0.8
    for f in bm.faces:
        f.smooth = True
        for loop in f.loops:
            a = vert_ao.get(loop.vert, 1.0)
            loop[col_layer] = (a, a, a, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_hi")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name + "_hi", me)
    bpy.context.scene.collection.objects.link(ob)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    mod = ob.modifiers.new("Decimate", "DECIMATE")
    mod.ratio = min(1.0, TARGET_TRIS / tris)
    dg = bpy.context.evaluated_depsgraph_get()
    low = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    low.name = name
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    for p in low.polygons:
        p.use_smooth = True
    try:
        low.set_sharp_from_angle(angle=math.radians(42))
    except Exception as e:
        print("sharp edges not set:", e)
    if len(low.color_attributes):
        low.color_attributes.active_color = low.color_attributes[0]
        low.color_attributes.render_color_index = 0
    print(name, "colour layers:", [(c.name, c.domain, c.data_type) for c in low.color_attributes])
    out = bpy.data.objects.new(name, low)
    bpy.context.scene.collection.objects.link(out)
    print(name, "tris", sum(len(p.vertices) - 2 for p in low.polygons))
    return out


# ---------------------------------------------------------------- clean and build
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for blk in (bpy.data.meshes, bpy.data.materials):
    for d in list(blk):
        if d.users == 0:
            blk.remove(d)

mat = bpy.data.materials.new("Rock")
mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "Color"
mix = mat.node_tree.nodes.new("ShaderNodeMix")
mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1.0
mix.inputs[6].default_value = (0.42, 0.33, 0.25, 1)
mat.node_tree.links.new(attr.outputs["Color"], mix.inputs[7])
mat.node_tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.9

VARIANTS = [
    # name, seed, profile (t, radius), aspect, extras
    ("Stack0", 3, [(0, 0.92), (0.04, 0.8), (0.12, 0.9), (0.5, 0.84), (0.85, 0.7), (1, 0.6)], 2.5, dict(lean=0.1, tilt=0.12)),
    ("Stack1", 8, [(0, 0.9), (0.05, 0.76), (0.2, 0.86), (0.6, 0.66), (0.9, 0.5), (1, 0.38)], 4.0, dict(lean=0.25, tilt=0.2, joints=8)),
    ("Stack2", 14, [(0, 0.95), (0.05, 0.84), (0.3, 0.96), (0.7, 0.92), (0.92, 0.8), (1, 0.7)], 1.6, dict(tilt=0.08, strata_amp=0.09)),
    ("Stack3", 21, [(0, 0.78), (0.06, 0.6), (0.3, 0.66), (0.6, 0.8), (0.85, 0.92), (1, 0.82)], 3.0, dict(lean=0.12, tilt=0.1, facet=0.09)),
    ("Stack4", 29, [(0, 0.96), (0.08, 0.86), (0.4, 0.8), (0.75, 0.5), (0.9, 0.34), (1, 0.2)], 3.2, dict(lean=0.3, tilt=0.05, lobe=0.2)),
    ("Stack5", 36, [(0, 0.97), (0.06, 0.88), (0.5, 0.93), (0.9, 0.88), (1, 0.8)], 1.1, dict(tilt=0.15, strata_amp=0.06, boulders=6)),
    ("Stack6", 44, [(0, 0.88), (0.05, 0.72), (0.15, 0.8), (0.55, 0.7), (0.8, 0.74), (1, 0.62)], 5.0, dict(lean=0.18, tilt=0.1, joints=9, lobe=0.18)),
    ("Stack7", 52, [(0, 0.95), (0.04, 0.82), (0.25, 0.9), (0.8, 0.84), (0.95, 0.8), (1, 0.76)], 2.8, dict(tilt=0.02, strata_amp=0.08, joints=7)),
]
objs = []
for i, (name, seed, profile, aspect, kw) in enumerate(VARIANTS):
    ob = build_stack(name, seed, profile, aspect, **kw)
    ob.data.materials.append(mat)
    # lay them out in a row for viewing, at a believable size; exported positions are reset below
    ob.scale = (1, 1, aspect)
    ob.location = (i * 3.2, 0, 0)
    ob["aspect"] = aspect
    objs.append(ob)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, ".cache", "blend", "rocks.blend"))
# export at unit size, all at the origin
saved = [(o.location.copy(), o.scale.copy()) for o in objs]
for o in objs:
    o.location = (0, 0, 0)
    o.scale = (1, 1, 1)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True, export_materials="NONE", export_extras=True)
if "export_vertex_color" in props:
    kw["export_vertex_color"] = "ACTIVE"
if "export_all_vertex_colors" in props:
    kw["export_all_vertex_colors"] = False
if "export_active_vertex_color_when_no_material" in props:
    kw["export_active_vertex_color_when_no_material"] = True
bpy.ops.export_scene.gltf(**kw)
for o, (loc, sc) in zip(objs, saved):
    o.location = loc
    o.scale = sc
print("exported", os.path.getsize(OUT) // 1024, "kB", [k for k in props if "color" in k])
