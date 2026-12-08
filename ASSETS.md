# ASSETS.md

Everything in the game that was not written by hand in this repository.

## Third-party

| File | Source | Licence | Notes |
|------|--------|---------|-------|
| `public/sky/gold.jpg` | [Wasteland Clouds (Pure Sky)](https://polyhaven.com/a/wasteland_clouds_puresky), Poly Haven, by Jarod Guest and Sergej Majboroda | CC0 | 4k HDRI, upper hemisphere, re-encoded by `tools/blender/make_skies.py` |
| `public/sky/sunset.jpg` | [Belfast Sunset (Pure Sky)](https://polyhaven.com/a/belfast_sunset_puresky), Poly Haven, by Dimitrios Savva, Greg Zaal and Jarod Guest | CC0 | same processing |
| `public/sky/dusk.jpg` | [Qwantani Dusk 2 (Pure Sky)](https://polyhaven.com/a/qwantani_dusk_2_puresky), Poly Haven, by Greg Zaal and Jarod Guest | CC0 | same processing |
| `public/tex/cliff_diff.jpg`, `cliff_nor.jpg` | [Marble Cliff 03](https://polyhaven.com/a/marble_cliff_03), Poly Haven, by Amal Kumar | CC0 | 1k diffuse and OpenGL normal map, unmodified |
| `public/tex/grass_diff.jpg` | [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock), Poly Haven | CC0 | 1k diffuse, unmodified |

Libraries (npm): three (MIT), three-mesh-bvh (MIT); build and test only: vite (MIT), playwright-core (Apache-2.0).

## Generated on this machine

Built by scripts in `tools/blender/`, run in Blender through the MCP tools; no third-party geometry.

| File | Script |
|------|--------|
| `public/models/saltwing.glb` (model and its painted texture atlas) | `tools/blender/build_plane.py` |
| `public/models/rocks.glb` (eight sea-stack shapes) | `tools/blender/build_rocks.py` |

No FLUX-generated images are committed yet.
