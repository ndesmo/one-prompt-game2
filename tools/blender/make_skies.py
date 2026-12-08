# Turns Poly Haven sky HDRIs into the sky textures the game loads.
# Run inside Blender with REPO set to the repository folder:
#   exec(open(REPO + "/tools/blender/make_skies.py").read(), {"REPO": REPO})
# Input:  .cache/hdri/<id>_4k.hdr (downloaded from polyhaven.com, CC0)
# Output: public/sky/<name>.jpg, the upper hemisphere, sun rolled to the centre column,
#         stored as sRGB of c*K/(1+c*K) so the shader can undo it and get highlights back.
import bpy, os, json
import numpy as np

SKIES = [
    ("wasteland_clouds_puresky", "gold"),
    ("qwantani_sunset_puresky", "gold2"),
    ("belfast_sunset_puresky", "sunset"),
    ("qwantani_dusk_2_puresky", "dusk"),
]
K = 0.6
meta = {}
for sky_id, name in SKIES:
    path = os.path.join(REPO, ".cache", "hdri", sky_id + "_4k.hdr")
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[:, :, :3]
    bpy.data.images.remove(img)
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    small = lum.reshape(h // 8, 8, w // 8, 8).mean((1, 3))
    iy, ix = np.unravel_index(small.argmax(), small.shape)
    sun_u = (ix + 0.5) / (w // 8)
    sun_el = ((iy + 0.5) / (h // 8) - 0.5) * 180.0
    a = np.roll(a, int(round((0.5 - sun_u) * w)), axis=1)
    top = a[h // 2:, :, :]
    enc = top * K / (1.0 + top * K)
    srgb = np.clip(enc, 0, 1) ** (1 / 2.2)
    out = bpy.data.images.new("sky_" + name, w, h // 2, alpha=False)
    rgba = np.ones((h // 2, w, 4), np.float32)
    rgba[:, :, :3] = srgb
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = os.path.join(REPO, "public", "sky", name + ".jpg")
    out.file_format = "JPEG"
    out.save(quality=90)
    bpy.data.images.remove(out)
    horizon = top[4:40].mean((0, 1))
    zenith = top[-200:].mean((0, 1))
    sunside = top[4:60, w // 2 - 200: w // 2 + 200].mean((0, 1))
    meta[name] = {
        "sunEl": round(float(sun_el), 2),
        "peak": round(float(small.max()), 1),
        "horizon": [round(float(x), 3) for x in horizon],
        "zenith": [round(float(x), 3) for x in zenith],
        "sunside": [round(float(x), 3) for x in sunside],
        "mean": [round(float(x), 3) for x in top.mean((0, 1))],
    }
    print(name, meta[name])
print(json.dumps(meta))
